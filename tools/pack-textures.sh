set -e
KTX=${KTX:-toktx}
SRC=client/public/tex
OUT=client/public/gpu
TMP=$(mktemp -d)
mkdir -p "$OUT"
for f in "$SRC"/*-color.webp "$SRC"/*-normal.webp "$SRC"/*-orm.webp "$SRC"/decals.webp; do
  n=$(basename "$f" .webp)
  python3 -c "import sys; from PIL import Image, ImageOps; ImageOps.flip(Image.open(sys.argv[1])).save(sys.argv[2])" "$f" "$TMP/$n.png"
  case $n in
    *-normal) $KTX --t2 --encode uastc --uastc_quality 2 --uastc_rdo_l 1.2 --zcmp 19 --genmipmap --assign_oetf linear --assign_primaries none "$OUT/$n.ktx2" "$TMP/$n.png" ;;
    *-orm) $KTX --t2 --encode etc1s --clevel 3 --qlevel 200 --genmipmap --assign_oetf linear --assign_primaries none "$OUT/$n.ktx2" "$TMP/$n.png" ;;
    decals) $KTX --t2 --encode uastc --uastc_quality 2 --uastc_rdo_l 2 --zcmp 19 --genmipmap --assign_oetf srgb "$OUT/$n.ktx2" "$TMP/$n.png" ;;
    *) $KTX --t2 --encode etc1s --clevel 3 --qlevel 235 --genmipmap --assign_oetf srgb "$OUT/$n.ktx2" "$TMP/$n.png" ;;
  esac
done
rm -r "$TMP"
du -ch "$OUT"/* | tail -1
