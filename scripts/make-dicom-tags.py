"""Writes ingest/src/tags.mjs: the type of every field that DICOM defines, for files that do not state it. From pydicom's copy of PS3.6."""
from collections import defaultdict
from pathlib import Path
from pydicom._dicom_dict import DicomDictionary, RepeatersDictionary
import pydicom

by = defaultdict(lambda: defaultdict(list))
for tag, (vr, *_) in DicomDictionary.items():
    if vr != "NONE" and tag >> 16 > 2: by[vr.replace(" or ", "|")][tag >> 16].append(tag & 0xFFFF)
# Curves and overlays can be there several times, in groups 5000, 5002 and so on, and 6000 likewise.
for mask, (vr, *_) in RepeatersDictionary.items():
    if mask[:4] in ("50xx", "60xx") and "x" not in mask[4:]: by[vr.replace(" or ", "|")][int(mask[:2] + "00", 16)].append(int(mask[4:], 16))
lines = [f'  {vr if vr.isalpha() else chr(34) + vr + chr(34)}: "' + " ".join(f"{g:04x}:" + ",".join(f"{e:x}" for e in sorted(set(l))) for g, l in sorted(groups.items())) + '",' for vr, groups in sorted(by.items())]
Path(__file__).parent.parent.joinpath("ingest/src/tags.mjs").write_text(f"""// The type (VR) of every field that DICOM defines, for files that do not state it. Written by scripts/make-dicom-tags.py from pydicom {pydicom.__version__}.
const TAGS = {{
{chr(10).join(lines)}
}};

let types;

/** Two letters, or several types with | between them where that depends on the image. undefined for private and unknown fields. */
export function typeOf(tag) {{
  if (!types) {{
    types = new Map();
    for (const [type, groups] of Object.entries(TAGS))
      for (const group of groups.split(" ")) for (const element of group.slice(5).split(",")) types.set(parseInt(group.slice(0, 4), 16) * 0x10000 + parseInt(element, 16), type);
  }}
  const group = tag >>> 16, element = tag & 0xffff;
  if (group & 1) return element >= 0x10 && element <= 0xff ? "LO" : undefined; // the name of who defines the private fields that follow
  if (element === 0) return "UL";
  return types.get((group & 0xff00) === 0x5000 || (group & 0xff00) === 0x6000 ? (group & 0xff00) * 0x10000 + element : tag);
}}
""")
