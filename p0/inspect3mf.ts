import { unzipSync, strFromU8 } from "fflate";
import { readFileSync } from "node:fs";
const files = unzipSync(new Uint8Array(readFileSync(process.argv[2]!)));
for (const [k, v] of Object.entries(files)) console.log(k, v.length);
for (const k of Object.keys(files)) if (/\.model$/i.test(k)) {
  const s = strFromU8(files[k]!);
  console.log("---", k, s.length); console.log(s.slice(0, 900).replace(/<vertices>[\s\S]*?<\/vertices>/, "<vertices>…</vertices>"));
  console.log("items:", s.match(/<item[^>]*>/g)?.slice(0,5), "components:", s.match(/<component[^>]*>/g)?.slice(0,5));
}
