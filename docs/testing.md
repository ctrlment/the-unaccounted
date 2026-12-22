# Testing

Stop any running copy first. Set `CHROME_PATH` if Playwright's own browser is not installed.

| Command | Checks |
| --- | --- |
| `npm test` | Rules, 300 solvable seeds, a two player match, a six player match on a bad connection |
| `npm run build` with `VITE_TEST=1`, then `npm run test:browser` | A full match in separate browsers, one phone sized |
| Same build, then `npm run test:audio` | Sound starts after a click, left and right, distance, walls, echo, every recording |
| Same build, then `npm run test:motion` | Pictures of every gait in `shots/motion.png`, and how far planted feet slide |
| Same build, then `npm run test:listen` | Walks a solo game, records the sound in four layers and takes 24 pictures in `shots/listen` |
| Same build, then `npm run photos` | Photos and measurements from fixed cameras |

`VITE_TEST=1` exposes a test handle on the page. Never release a build made with it.

## The bad connection

`tests/stress.test.ts` puts four of the six players behind a proxy that adds 90 to 150 ms each way and holds 2% of packets for a further 260 ms. WebSocket runs on TCP, so a lost packet arrives late instead of never.

Set `STRESS_LOG=1` to print progress.

## Measuring on a real computer

Settings, Run benchmark. It walks a fixed route for 25 seconds and shows the graphics card, average, slowest 1% and frame time. Browsers cannot exceed the screen's refresh rate.

## The mix

Measured from recordings of a solo walk on 22 December 2026, before and after the remix.

| | Before | After |
| --- | --- | --- |
| Energy below 150 Hz | 73% | 38% |
| Highest peak | +0.4 dBFS, clipped | -3.0 dBFS |
| Loudness range | 16.5 LU | 11.8 LU |

The robot stands still for part of each walk, so compare trends, not single decibels.
