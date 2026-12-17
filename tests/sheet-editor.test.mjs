import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {newProject,importSheet,formFields,readFields,projectDetails} from '../lib/sheet-editor.js';
import {autoFillCoordinates,fillMissingCoordinates,sheetDocument} from '../lib/project-autofill.js';
import {mergeSheet} from '../lib/chantier-sheet.js';

const sample={
 devis:'000042',sheetDate:'01/02/2026',client:'Entreprise fictive',siteName:'Clinique du Test',
 name:'Éclairage – Clinique du Test',chantier:'Pose de luminaires',adresse:'2 rue Exemple\n00000 Ville',
 reference:'BC-TEST',billingAddress:'3 rue Fictive\n00000 Ville',clientDetail:'Service technique',
 clientEmail:'agence@example.org',clientPhone:'0100000000',siret:'12345678901234',
 tasks:[{code:'1.2',title:'Lot A',description:'Détails',quantity:'2',unit:'U'}]
};
const pdf={id:'f',name:'fiche.pdf',eTag:'version',blob:{name:'fiche.pdf'}};
function setup(t,meta={}){
 const window=new JSDOM().window;
 globalThis.document=window.document;
 t.after(()=>{window.close();delete globalThis.document;});
 const get=id=>document.getElementById(id);
 const writes=[];
 const ctx={
  userName:'Bureau',categories:[{id:'cat',name:'À préparer'}],project:{id:'p',name:'000042 - Dossier'},meta,
  modal(_,html){document.body.innerHTML=html;},guard(){},async prepare(){},async done(){},
  ui:{data:{clients:[]},role:()=>'admin',async save(kind){writes.push(kind);}},
  g:{
   named:async()=>null,folder:async(_,name)=>{writes.push('folder');return {id:name};},
   upload:async()=>{writes.push('upload');return pdf;}
  },
  read:async()=>sample,save:async (project,next)=>{writes.push('save');ctx.result=next;}
 };
 const select=file=>{
  const field=get('sheetUpload');
  Object.defineProperty(field,'files',{value:[file],configurable:true});
  return field.onchange();
 };
 const submit=()=>document.forms[0].onsubmit({preventDefault(){}});
 return {ctx,get,writes,submit,select};
}

test('nouveau chantier, fiche et site distincts au seul clic de validation',async t=>{
 const {ctx,get,writes,submit,select}=setup(t);
 ctx.project=null;newProject(ctx);
 await select(pdf.blob);
 assert.equal(get('f-adresse').value,sample.adresse);
 assert.equal(get('f-billingAddress').value,sample.billingAddress);
 assert.equal(get('f-telephone').value,'');
 assert.equal(get('f-email').value,'');
 assert.equal(get('f-reference').value,'BC-TEST');
 assert.equal(get('f-chantier').value,sample.chantier);
 get('f-name').value='Titre de mon choix';
 assert.deepEqual(writes,[]);
 await submit();
 assert.deepEqual(writes,['folder','folder','upload','clients','save']);
 const [client]=ctx.ui.data.clients;
 assert.equal(client.billingAddress,sample.billingAddress);
 assert.equal(client.sites[0].address,sample.adresse);
 assert.equal(client.sites[0].phone,'');
 assert.equal(client.id,ctx.result.clientId);
 assert.equal(client.sites[0].id,ctx.result.siteId);
 assert.equal(ctx.result.name,'Titre de mon choix');
 assert.equal(ctx.result.tasks[0].sheetSource.fileId,pdf.id);
 assert.equal(ctx.result.sheetImport.date,sample.sheetDate);
 for(const key of ['clientPhone','clientEmail','billingAddress','siret'])assert.equal(key in ctx.result,false);
});

test('la création manuelle reste disponible après retrait ou refus d’un fichier',async t=>{
 const {ctx,get,writes,submit,select}=setup(t);
 ctx.project=null;newProject(ctx);get('f-name').value='Saisie manuelle';
 await select({name:'texte.txt'});
 assert.equal(get('sheetConfirm').disabled,true);
 await submit();assert.deepEqual(writes,[]);
 await get('sheetClear').onclick();
 assert.equal(get('f-name').value,'Saisie manuelle');
 await submit();
 assert.deepEqual(writes,['folder','save']);
 assert.equal(ctx.result.name,'Saisie manuelle');
});

test('choix tardif ou devis erroné, aucune reprise de la mauvaise feuille',async t=>{
 const {ctx,get,writes,submit}=setup(t,{devis:'42'});
 let finish;
 ctx.read=async f=>f===pdf.blob?new Promise(r=>{finish=r;}):{...sample,devis:'43'};
 await importSheet(ctx,[pdf,{...pdf,id:'f2',blob:{}}]);
 const field=get('sheetFile');
 assert.equal(field.value,'');assert.equal(get('sheetConfirm').disabled,true);
 field.value='0';const first=field.onchange();
 field.value='1';await field.onchange();
 finish(sample);await first;
 assert.match(get('sheetState').textContent,/correspond pas/);
 assert.equal(get('f-client'),null);
 await submit();assert.deepEqual(writes,[]);
});

test('ancienne adresse polluée, titre de dossier, validation sans créer de client, pas de réimportation intempestive',async t=>{
 const {ctx,get,writes,submit}=setup(t,{
  name:'000042 - Dossier',adresse:'Clinique\n'+sample.adresse+'\nRéférence BC-TEST',
  devis:'42',coordinateSource:{fileId:pdf.id},tasks:[{sheetKey:'42:1.2',id:'t',status:'En cours'}]
 });
 await importSheet(ctx,[pdf]);
 assert.equal(get('f-adresse').value,sample.adresse);
 assert.equal(get('f-name').value,sample.name);
 get('sheetLink').checked=false;
 await submit();
 assert.deepEqual(writes,['save']);
 assert.equal(ctx.result.tasks.length,1);
 assert.equal(ctx.result.tasks[0].status,'En cours');
 assert.equal(await autoFillCoordinates({},ctx.project,{...ctx.result,adresse:''}),null);
 assert.throws(()=>mergeSheet({devis:'43'},sample,{}),/correspond pas/);
});

test('corrections manuelles conservées, les suggestions ne sont appliquées que sur demande',async t=>{
 const {ctx,get,submit}=setup(t,{name:'Titre corrigé',adresse:'Lieu corrigé',contactVerified:true});
 await importSheet(ctx,[pdf]);
 assert.equal(get('f-adresse').value,'Lieu corrigé');
 document.querySelector('[data-choose="adresse"]').click();
 await submit();
 assert.equal(ctx.result.name,'Titre corrigé');
 assert.equal(ctx.result.adresse,sample.adresse);
});

test('relance après échec de la base client sans dupliquer le fichier',async t=>{
 const {ctx,get,writes,submit,select}=setup(t);
 let attempts=0;
 ctx.ui.save=async()=>{if(!attempts++)throw Error('Conflit');};
 ctx.project=null;newProject(ctx);await select(pdf.blob);await submit();
 assert.match(get('sheetError').textContent,/Conflit/);
 assert.deepEqual(ctx.ui.data.clients,[]);
 assert.equal(ctx.result,undefined);
 await submit();
 assert.deepEqual(writes,['folder','folder','upload','save']);
 assert.equal(ctx.ui.data.clients.length,1);
 assert.equal(ctx.result.adresse,sample.adresse);
});

test('la fiche partagée exclut les données de facturation et préserve le texte sur deux lignes',async t=>{
 const {ctx}=setup(t);
 const result=fillMissingCoordinates({devis:'42',name:ctx.project.name},sample,{},ctx.project.name);
 assert.equal(result.name,sample.name);
 assert.equal(result.siteName,sample.siteName);
 assert.equal(result.billingAddress,undefined);
 assert.equal(result.siret,undefined);
 assert.equal(result.tasks,undefined);
 assert.equal(sheetDocument('Feuille.pdf'),true);
 assert.equal(sheetDocument('rapport.pdf'),false);
 assert.equal(sheetDocument('42.pdf',true),true);
 const injection='</textarea><img src=x onerror=alert(1)>';
 document.body.innerHTML=formFields({...result,chantier:injection})+projectDetails({...result,siteName:injection});
 assert.equal(document.querySelector('img'),null);
 assert.equal(readFields({}).adresse,sample.adresse);
 assert.equal(readFields({}).chantier,injection);
});

test('une ancienne liste de sites quitte le champ adresse lors de la reprise du même PDF',async t=>{
 const {ctx,get}=setup(t,{name:'Visites',devis:'000042',sheetImport:{fileId:pdf.id},adresse:'*École A\n*École B\nRéférence BC'});
 ctx.read=async()=>({...sample,adresse:'',siteName:'',siteNotes:'*École A\n*École B'});
 await importSheet(ctx,[pdf]);
 assert.equal(get('f-adresse').value,'');
 assert.equal(get('f-siteNotes').value,'*École A\n*École B');
});
