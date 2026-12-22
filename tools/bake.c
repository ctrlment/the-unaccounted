#include <stdint.h>
#ifdef __wasm__
#define sqrtf __builtin_sqrtf
#define fabsf __builtin_fabsf
#define fminf(a, b) ({ float fa = (a), fb = (b); fa < fb ? fa : fb; })
#define fmaxf(a, b) ({ float fa = (a), fb = (b); fa > fb ? fa : fb; })
#else
#include <math.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#endif

#define GAIN 1.25f

typedef struct { float x, y, z; } V;
typedef struct { V a, e1, e2; float albedo; } Tri;
typedef struct { V lo, hi; int left, count; } Node;
typedef struct { V p, n; float half; int kind; } Lamp;

static Tri *tri;
static V *mid;
static int *order;
static Node *node;
static int nodes = 1, tris, lamps, samples, rays, bounces;
static Lamp *lamp;

static V sub(V a, V b) { return (V){a.x - b.x, a.y - b.y, a.z - b.z}; }
static V add(V a, V b) { return (V){a.x + b.x, a.y + b.y, a.z + b.z}; }
static V mul(V a, float k) { return (V){a.x * k, a.y * k, a.z * k}; }
static float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static V cross(V a, V b) { return (V){a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static V unit(V a) { return mul(a, 1.f / (sqrtf(dot(a, a)) + 1e-12f)); }
static float axis(V a, int i) { return i == 0 ? a.x : i == 1 ? a.y : a.z; }

static uint32_t next(uint32_t *s) { *s ^= *s << 13; *s ^= *s >> 17; *s ^= *s << 5; return *s; }
static float rnd(uint32_t *s) { return (next(s) >> 8) * (1.f / 16777216.f); }

static void turn(uint32_t *s, float *c, float *n) {
  float x, y, d;
  do {
    x = rnd(s) * 2 - 1;
    y = rnd(s) * 2 - 1;
    d = x * x + y * y;
  } while (d > 1 || d < 1e-6f);
  d = 1 / sqrtf(d);
  *c = x * d;
  *n = y * d;
}

static void grow(Node *n, V p) {
  n->lo = (V){fminf(n->lo.x, p.x), fminf(n->lo.y, p.y), fminf(n->lo.z, p.z)};
  n->hi = (V){fmaxf(n->hi.x, p.x), fmaxf(n->hi.y, p.y), fmaxf(n->hi.z, p.z)};
}

static void split(int id, int first, int count) {
  Node *n = &node[id];
  n->lo = (V){1e9, 1e9, 1e9};
  n->hi = (V){-1e9, -1e9, -1e9};
  V lo = n->lo, hi = n->hi;
  Node c = {lo, hi, 0, 0};
  for (int i = first; i < first + count; i++) {
    Tri *t = &tri[order[i]];
    grow(n, t->a);
    grow(n, add(t->a, t->e1));
    grow(n, add(t->a, t->e2));
    grow(&c, mid[order[i]]);
  }
  n->left = first;
  n->count = count;
  if (count <= 4) return;
  V d = sub(c.hi, c.lo);
  int ax = d.x > d.y ? (d.x > d.z ? 0 : 2) : (d.y > d.z ? 1 : 2);
  float cut = (axis(c.lo, ax) + axis(c.hi, ax)) * .5f;
  int i = first, j = first + count - 1;
  while (i <= j) {
    if (axis(mid[order[i]], ax) < cut) i++;
    else { int t = order[i]; order[i] = order[j]; order[j--] = t; }
  }
  if (i == first || i == first + count) return;
  int l = nodes;
  nodes += 2;
  n->left = l;
  n->count = 0;
  split(l, first, i - first);
  split(l + 1, i, first + count - i);
}

static int box(Node *n, V o, V inv, float far, float *near) {
  float a = (n->lo.x - o.x) * inv.x, b = (n->hi.x - o.x) * inv.x;
  float c = (n->lo.y - o.y) * inv.y, d = (n->hi.y - o.y) * inv.y;
  float e = (n->lo.z - o.z) * inv.z, f = (n->hi.z - o.z) * inv.z;
  float t0 = fmaxf(fmaxf(fminf(a, b), fminf(c, d)), fminf(e, f));
  float t1 = fminf(fminf(fmaxf(a, b), fmaxf(c, d)), fmaxf(e, f));
  *near = t0;
  return t1 >= fmaxf(t0, 0) && t0 < far;
}

static int trace(V o, V d, float far, int any, float *hit) {
  V inv = {1.f / (fabsf(d.x) < 1e-9f ? 1e-9f : d.x), 1.f / (fabsf(d.y) < 1e-9f ? 1e-9f : d.y), 1.f / (fabsf(d.z) < 1e-9f ? 1e-9f : d.z)};
  int stack[64], top = 0, best = -1;
  stack[top++] = 0;
  while (top) {
    Node *n = &node[stack[--top]];
    float near;
    if (!box(n, o, inv, far, &near)) continue;
    if (n->count) {
      for (int i = n->left; i < n->left + n->count; i++) {
        Tri *t = &tri[order[i]];
        V p = cross(d, t->e2);
        float det = dot(t->e1, p);
        if (fabsf(det) < 1e-12f) continue;
        float k = 1.f / det;
        V s = sub(o, t->a);
        float u = dot(s, p) * k;
        if (u < 0 || u > 1) continue;
        V q = cross(s, t->e1);
        float v = dot(d, q) * k;
        if (v < 0 || u + v > 1) continue;
        float h = dot(t->e2, q) * k;
        if (h > 1e-4f && h < far) {
          far = h;
          best = order[i];
          if (any) return best;
        }
      }
    } else {
      float a, b;
      int ha = box(&node[n->left], o, inv, far, &a), hb = box(&node[n->left + 1], o, inv, far, &b);
      if (ha && hb) {
        stack[top++] = a < b ? n->left + 1 : n->left;
        stack[top++] = a < b ? n->left : n->left + 1;
      } else if (ha) stack[top++] = n->left;
      else if (hb) stack[top++] = n->left + 1;
    }
  }
  *hit = far;
  return best;
}

static void direct(V p, V n, int per, uint32_t *s, float e[2]) {
  e[0] = e[1] = 0;
  for (int i = 0; i < lamps; i++) {
    Lamp *l = &lamp[i];
    V to = sub(l->p, p);
    float d2 = dot(to, to);
    float reach = l->kind ? 11 : 17;
    if (d2 > reach * reach) continue;
    if (dot(to, n) < -1) continue;
    float sum = 0;
    int m = l->kind ? (per + 1) / 2 : per;
    for (int k = 0; k < m; k++) {
      V q = l->p;
      if (l->kind) {
        q.x += (rnd(s) - .5f) * .06f;
        q.y += (rnd(s) - .5f) * .1f;
        q.z += (rnd(s) - .5f) * .06f;
      } else {
        q.x += ((k + rnd(s)) / m - .5f) * 2 * l->half;
        q.z += (rnd(s) - .5f) * .05f;
        if (p.y > l->p.y) {
          q.z += (k & 1 ? 1 : -1) * .235f;
          q.y -= .02f;
        }
      }
      V d = sub(q, p);
      float r2 = dot(d, d), r = sqrtf(r2);
      d = mul(d, 1 / r);
      float c = dot(d, n);
      if (c <= 0) continue;
      float g = -dot(d, l->n);
      g = l->kind ? fmaxf(.12f, .35f + .65f * g) : p.y > l->p.y ? .17f : fmaxf(.05f, g);
      float t;
      if (trace(p, d, r - .06f, 1, &t) >= 0) continue;
      sum += c * g / fmaxf(r2, .03f);
    }
    e[l->kind] += sum / m;
  }
}

static void sample(int i, int seed, const float *in, float *out) {
  uint32_t s = (uint32_t)(i + seed) * 2654435761u ^ 0x9e3779b9u;
  if (!s) s = 1;
  for (int k = 0; k < 4; k++) next(&s);
  const float *f = in + i * 6;
  V n = {f[3], f[4], f[5]};
  int probe = n.x == 0 && n.y == 0 && n.z == 0;
  V p = {f[0], f[1], f[2]};
  if (!probe) p = add(p, mul(n, .004f));
  float e[2] = {0, 0}, open = 0, far[2] = {0, 0};
  if (probe) {
    V dirs[6] = {{1, 0, 0}, {-1, 0, 0}, {0, 1, 0}, {0, 1, 0}, {0, 0, 1}, {0, 0, -1}};
    for (int k = 0; k < 6; k++) {
      float d[2];
      direct(p, dirs[k], 12, &s, d);
      e[0] += d[0] / 6;
      e[1] += d[1] / 6;
    }
  } else direct(p, n, 14, &s, e);
  V t = fabsf(n.x) > .6f ? (V){0, 1, 0} : (V){1, 0, 0};
  if (probe) n = (V){0, 1, 0};
  V b = unit(cross(n, t));
  t = cross(b, n);
  for (int k = 0; k < rays; k++) {
    float u = (k + rnd(&s)) / rays, cs, sn;
    turn(&s, &cs, &sn);
    V d;
    if (probe) {
      float z = 1 - 2 * u, r = sqrtf(fmaxf(0, 1 - z * z));
      d = (V){r * cs, z, r * sn};
    } else {
      float r = sqrtf(u);
      d = add(add(mul(t, r * cs), mul(b, r * sn)), mul(n, sqrtf(1 - u)));
    }
    V x = p;
    float left = 1;
    for (int step = 0; step < bounces; step++) {
      float h;
      int id = trace(x, d, 40, 0, &h);
      if (!step) open += id < 0 || h > 1.1f ? 1 : h / 1.1f;
      if (id < 0) break;
      Tri *q = &tri[id];
      V m = unit(cross(q->e1, q->e2));
      if (dot(m, d) > 0) m = mul(m, -1);
      x = add(add(x, mul(d, h)), mul(m, .004f));
      left *= q->albedo;
      float g[2];
      direct(x, m, 1, &s, g);
      far[0] += left * fminf(g[0], 1.6f);
      far[1] += left * fminf(g[1], .7f);
      V side = unit(cross(m, fabsf(m.x) > .6f ? (V){0, 1, 0} : (V){1, 0, 0})), over = cross(side, m);
      float e2 = rnd(&s), r = sqrtf(e2);
      turn(&s, &cs, &sn);
      d = add(add(mul(over, r * cs), mul(side, r * sn)), mul(m, sqrtf(1 - e2)));
    }
  }
  float *o = out + i * 3;
  o[0] = e[0] + far[0] / rays * GAIN;
  o[1] = e[1] + far[1] / rays * GAIN;
  o[2] = open / rays;
}

static void build(float *raw) {
  for (int i = 0; i < tris; i++) {
    float *r = raw + i * 10;
    V a = {r[0], r[1], r[2]}, b = {r[3], r[4], r[5]}, c = {r[6], r[7], r[8]};
    tri[i] = (Tri){a, sub(b, a), sub(c, a), r[9]};
    mid[i] = mul(add(add(a, b), c), 1.f / 3);
    order[i] = i;
  }
  split(0, 0, tris);
}

#ifdef __wasm__
extern unsigned char __heap_base;
static uintptr_t top;

void *memset(void *d, int v, unsigned long n) { unsigned char *p = d; while (n--) *p++ = v; return d; }
void *memcpy(void *d, const void *s, unsigned long n) { unsigned char *p = d; const unsigned char *q = s; while (n--) *p++ = *q++; return d; }

__attribute__((export_name("room"))) void *room(unsigned long bytes) {
  if (!top) top = (uintptr_t)&__heap_base;
  top = (top + 15) & ~(uintptr_t)15;
  uintptr_t at = top;
  top += bytes;
  long need = (long)((top + 65535) >> 16) - (long)__builtin_wasm_memory_size(0);
  if (need > 0) __builtin_wasm_memory_grow(0, need);
  return (void *)at;
}

__attribute__((export_name("setup"))) void setup(float *raw, int t, Lamp *l, int n, int r, int b) {
  tris = t;
  lamp = l;
  lamps = n;
  rays = r;
  bounces = b;
  tri = room(sizeof(Tri) * tris);
  mid = room(sizeof(V) * tris);
  order = room(4 * tris);
  node = room(sizeof(Node) * (tris * 2 + 2));
  build(raw);
}

__attribute__((export_name("tree"))) Node *tree(void) { return node; }
__attribute__((export_name("size"))) int size(void) { return nodes; }
__attribute__((export_name("list"))) int *list(void) { return order; }

__attribute__((export_name("run"))) void run(int seed, int count, const float *from, float *to) {
  for (int i = 0; i < count; i++) sample(i, seed, from, to);
}
#else
static float *in;
static float *out;
static int cursor;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;

static void *work(void *arg) {
  (void)arg;
  for (;;) {
    pthread_mutex_lock(&lock);
    int from = cursor;
    cursor += 512;
    pthread_mutex_unlock(&lock);
    if (from >= samples) return 0;
    for (int i = from; i < from + 512 && i < samples; i++) sample(i, 0, in, out);
  }
}

int main(int argc, char **argv) {
  if (argc < 6) return 1;
  FILE *f = fopen(argv[1], "rb");
  int head[3];
  if (!f || fread(head, 4, 3, f) != 3) return 2;
  tris = head[0];
  lamps = head[1];
  samples = head[2];
  rays = atoi(argv[3]);
  int threads = atoi(argv[4]);
  bounces = atoi(argv[5]);
  float *raw = malloc((size_t)tris * 40);
  tri = malloc(sizeof(Tri) * tris);
  mid = malloc(sizeof(V) * tris);
  order = malloc(4 * (size_t)tris);
  node = malloc(sizeof(Node) * (tris * 2 + 2));
  lamp = malloc(sizeof(Lamp) * lamps);
  in = malloc((size_t)samples * 24);
  out = malloc((size_t)samples * 12);
  if (fread(raw, 40, tris, f) != (size_t)tris || fread(lamp, sizeof(Lamp), lamps, f) != (size_t)lamps || fread(in, 24, samples, f) != (size_t)samples) return 3;
  fclose(f);
  build(raw);
  pthread_t id[16];
  for (int i = 0; i < threads; i++) pthread_create(&id[i], 0, work, 0);
  for (int i = 0; i < threads; i++) pthread_join(id[i], 0);
  f = fopen(argv[2], "wb");
  fwrite(out, 12, samples, f);
  fclose(f);
  printf("%d triangles, %d lights, %d samples, %d rays each, %d bounces\n", tris, lamps, samples, rays, bounces);
  return 0;
}
#endif
