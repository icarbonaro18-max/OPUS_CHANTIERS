import {readSheet,sheetInfo,sheetKeys,sheetVersion,projectOnly} from './chantier-sheet.js';

export function fillMissingCoordinates(meta,sheet,source,folderName=''){
 if(!meta.devis)throw Error('Le numéro du devis de la feuille ne correspond pas au dossier.');
 const next=projectOnly(sheetInfo(structuredClone(meta),sheet,{folderName}),meta);
 if(!sheetKeys.some(key=>meta[key]!==next[key]))return null;
 next.coordinateSource={...source,date:sheet.sheetDate,parserVersion:sheetVersion,importedAt:new Date().toISOString()};
 return next;
}

export const inSheetFolder=name=>/^01[ _-]+feuille[ _-]+chantier$/i.test(name);
export function sheetDocument(name,inFolder=false){
 return /\.pdf$/i.test(name)&&(inFolder||/feuille/i.test(name));
}
export async function sheetFiles(g,project,{nested=false}={}){
 const rows=await g.children(project.id);
 const files=rows.filter(f=>!f.folder&&sheetDocument(f.name));
 const walk=async(id,depth=0)=>{
  for(const item of await g.children(id)){
   if(item.folder){if(nested&&depth<4)await walk(item.id,depth+1);}
   else if(sheetDocument(item.name,true))files.push(item);
  }
 };
 for(const folder of rows.filter(f=>f.folder&&inSheetFolder(f.name)))await walk(folder.id);
 return files;
}
export function sheetSource(file){
 return {fileId:file.id,fileName:file.name,eTag:file.eTag||''};
}
export async function autoFillCoordinates(g,project,meta,read=readSheet){
 if(meta.client&&meta.adresse||!meta.devis||meta.sheetImport?.parserVersion===sheetVersion||meta.coordinateSource?.parserVersion===sheetVersion)return null;
 const files=await sheetFiles(g,project);
 // Several revisions require a deliberate choice through the existing PDF import.
 if(files.length!==1)return null;
 const file=files[0],sheet=await read(await g.bytes(file.id,file));
 return fillMissingCoordinates(meta,sheet,sheetSource(file),project.name);
}
