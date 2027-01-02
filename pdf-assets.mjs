import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
const src=path.dirname(fileURLToPath(import.meta.resolve("pdfjs-dist/package.json")));
const dest=path.join("public","pdfjs",JSON.parse(fs.readFileSync(path.join(src,"package.json"),"utf8")).version);
fs.mkdirSync(dest,{recursive:true});
fs.copyFileSync(path.join(src,"build","pdf.worker.min.mjs"),path.join(dest,"pdf.worker.min.mjs"));
fs.cpSync(path.join(src,"cmaps"),path.join(dest,"cmaps"),{recursive:true});
fs.copyFileSync(path.join(src,"LICENSE"),path.join(dest,"LICENSE"));
