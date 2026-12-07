/* Archivo Maestro: crea las hojas que falten a partir de la plantilla y permite editar cualquier hoja */
/* ══════════════════════════════════════════════════════
   La plantilla es el Archivo Maestro de MISOFT. Una hoja nueva se
   copia de ahí con todo (formato, fórmulas, validaciones, casillas)
   y después se vacían los datos propios de MISOFT, sin tocar las
   fórmulas ni las tablas de parámetros.
══════════════════════════════════════════════════════ */
const MA_TEMPLATE_DEFAULT='1_4E_CR_DD5_VGzRoJHTCbVR_cicf9qp8nnP7eWczcTU';
// head: filas de encabezado; keep: hoja de estructura que se copia completa; keepCols: columnas de parámetros que no se vacían
const MA_CFG={
  'Portada':{keep:true},
  'Seguimiento':{keep:true},
  'Cuadro Sinóptico':{head:2},
  'Auxiliar':{head:2, keepCols:['N','O','P']},
  'Auxiliar_Cartas':{head:1, keepCols:['M','N']}
};
const maCfg=t=>Object.assign({head:1,keepCols:[]},MA_CFG[t]||{});
const maRef=t=>`'${String(t).replace(/'/g,"''")}'`;
const maColIdx=L=>String(L).toUpperCase().split('').reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0)-1;
function maTemplateId(){ try{ return extractSheetId(localStorage.getItem('dcd_ma_template')||'')||MA_TEMPLATE_DEFAULT; }catch(e){ return MA_TEMPLATE_DEFAULT; } }
function maSetTemplate(v){ const id=extractSheetId(v)||(/^[A-Za-z0-9_-]{30,}$/.test(String(v).trim())?String(v).trim():''); try{ if(id) localStorage.setItem('dcd_ma_template',id); else localStorage.removeItem('dcd_ma_template'); }catch(e){} return id||MA_TEMPLATE_DEFAULT; }
async function maSheets(sid){ const o=await sheetsReq(`/${sid}?fields=properties.title,sheets.properties(sheetId,title,index,hidden,gridProperties(rowCount,columnCount))`); return {title:o.properties?.title||'', sheets:(o.sheets||[]).map(s=>s.properties)}; }
// Filas de encabezado de una hoja (para comparar con la plantilla)
async function maHeaders(sid,title,rows){ const v=(await sheetsReq(`/${sid}/values/${encodeURIComponent(maRef(title)+'!1:'+(rows||1))}`)).values||[]; return v.map(r=>r.map(x=>String(x||'').trim())); }

/* ---------- Estado: qué hojas tiene el proyecto frente a la plantilla ---------- */
async function maStatus(sid){
  const tid=maTemplateId();
  const [tpl,dst]=await Promise.all([maSheets(tid), maSheets(sid)]);
  const out={tplTitle:tpl.title, title:dst.title, sheets:[]};
  for(const t of tpl.sheets){
    const d=dst.sheets.find(x=>x.title===t.title); const c=maCfg(t.title);
    const it={title:t.title, tplId:t.sheetId, exists:!!d, id:d?.sheetId, missing:[], order:false};
    if(d&&!c.keep){ try{ const [h1,h2]=await Promise.all([maHeaders(tid,t.title,c.head), maHeaders(sid,t.title,c.head)]);
      const last=a=>(a[a.length-1]||[]); const ht=last(h1).filter(Boolean), hd=last(h2);
      it.missing=ht.filter(h=>!hd.some(x=>normH(x)===normH(h)));
      it.order=!it.missing.length && ht.some((h,i)=>normH(hd[i]||'')!==normH(h)); }catch(e){ it.err=e.message; } }
    out.sheets.push(it);
  }
  out.extra=dst.sheets.filter(d=>!tpl.sheets.some(t=>t.title===d.title)).map(d=>d.title);
  return out;
}

/* ---------- Crear hojas desde la plantilla ---------- */
// Copia la hoja con todo y deja en blanco los datos que no son fórmulas
async function maCreateSheet(sid,title,onStep){
  const tid=maTemplateId(); const tpl=await maSheets(tid); const t=tpl.sheets.find(x=>x.title===title);
  if(!t) throw new Error(`La plantilla no tiene la hoja «${title}»`);
  onStep&&onStep(`Copiando «${title}»…`);
  const np=await sheetsReq(`/${tid}/sheets/${t.sheetId}:copyTo`,'POST',{destinationSpreadsheetId:sid});
  const dst=await maSheets(sid); const idx=Math.min(t.index, dst.sheets.length-1);
  await sheetsReq(`/${sid}:batchUpdate`,'POST',{requests:[{updateSheetProperties:{properties:{sheetId:np.sheetId,title,index:idx,hidden:!!t.hidden},fields:'title,index,hidden'}}]});
  const c=maCfg(title);
  if(!c.keep){ onStep&&onStep(`Vaciando «${title}»…`); await maBlank(sid,np.sheetId,title,c); }
  return np.sheetId;
}
async function maBlank(sid,gid,title,c){
  const g=await sheetsReq(`/${sid}?ranges=${encodeURIComponent(maRef(title))}&includeGridData=true&fields=${encodeURIComponent('sheets(data(rowData(values(userEnteredValue))))')}`);
  const rows=g.sheets?.[0]?.data?.[0]?.rowData||[]; const keep=new Set((c.keepCols||[]).map(maColIdx)); const reqs=[];
  rows.forEach((r,ri)=>{ if(ri<c.head) return; const vals=r.values||[]; let touch=false;
    const nv=vals.map((cell,ci)=>{ const u=cell&&cell.userEnteredValue; if(!u) return {};
      if(u.formulaValue!=null||keep.has(ci)) return {userEnteredValue:u};
      touch=true; return 'boolValue' in u?{userEnteredValue:{boolValue:false}}:{}; });
    if(touch) reqs.push({updateCells:{start:{sheetId:gid,rowIndex:ri,columnIndex:0},rows:[{values:nv}],fields:'userEnteredValue'}}); });
  for(let i=0;i<reqs.length;i+=400) await sheetsReq(`/${sid}:batchUpdate`,'POST',{requests:reqs.slice(i,i+400)});
}
// Datos propios del proyecto en las hojas de estructura y de parámetros
async function maPersonalize(sid,created){
  const p=(typeof currentProject!=='undefined'&&currentProject)||{}; const data=[];
  const dst=await maSheets(sid); const has=t=>dst.sheets.some(s=>s.title===t);
  if(has('Portada')){
    if(created.includes('Portada')){ data.push({range:"'Portada'!B3",values:[[`Archivo Maestro ${p.name||''}`.trim()]]}); if(p.career) data.push({range:"'Portada'!B4",values:[[`${p.career}  ·  Diseño curricular y gestión docente`]]}); }
    data.push({range:"'Portada'!C34",values:[[sid]]});
    try{ const v=(await sheetsReq(`/${sid}/values/${encodeURIComponent("'Portada'!C15:C40")}`)).values||[];
      v.forEach((r,i)=>{ const s=dst.sheets.find(x=>x.title===String(r[0]||'').trim()); if(s) data.push({range:`'Portada'!I${15+i}`,values:[[String(s.sheetId)]]}); }); }catch(e){}
  }
  if(created.includes('Seguimiento')&&p.career) data.push({range:"'Seguimiento'!B2",values:[[p.career]]});
  if(created.includes('Auxiliar_Cartas')){
    data.push({range:"'Auxiliar_Cartas'!M18:N19",values:[[p.sigla1||p.name||'',p.career||''],[p.sigla2||'',p.career2||'']]});
    data.push({range:"'Auxiliar_Cartas'!N22",values:[['']]});
  }
  if(data.length) await sheetsReq(`/${sid}/values:batchUpdate`,'POST',{valueInputOption:'USER_ENTERED',data});
}
// Crea todas las hojas de la plantilla que no existan (en el orden de la plantilla)
async function maCreateMissing(sid,onStep,only){
  const tpl=await maSheets(maTemplateId()); const dst=await maSheets(sid); const created=[];
  for(const t of tpl.sheets){ if(dst.sheets.some(d=>d.title===t.title)) continue; if(only&&!only.includes(t.title)) continue;
    await maCreateSheet(sid,t.title,onStep); created.push(t.title); }
  if(created.length){ onStep&&onStep('Ajustando la portada…'); await maPersonalize(sid,created); }
  return created;
}

/* ══════════════════════════════════════════════════════
   EDITOR DE HOJAS
══════════════════════════════════════════════════════ */
let MAE=null; // {sid,title,gid,head,cells:[[{v,f,form,chk,keep}]],cols,rows,hdr:[],edits:{}, sel:[r,c], q, busy}
function maeEl(){ return document.getElementById('mae-content'); }
async function openSheetEditor(title){
  const sid=extractSheetId(currentProject?.url||''); if(!sid){ toast('El proyecto no tiene libro de Google Sheets','error'); return; }
  if(!gAccessToken){ googleSignIn(()=>openSheetEditor(title)); return; }
  if(MAE&&Object.keys(MAE.edits).length&&MAE.title!==title&&!confirm('Tenés cambios sin guardar en esta hoja. ¿Descartarlos?')) return;
  MAE={sid,title,edits:{},sel:null,q:'',busy:'load',list:[]};
  document.getElementById('modal-hoja').classList.add('active'); maeRender();
  try{ MAE.list=(await maSheets(sid)).sheets.map(s=>s.title); await maeLoad(); }
  catch(e){ MAE.busy=''; MAE.err=e.message; maeRender(); }
}
async function maeLoad(){
  const M=MAE; M.busy='load'; maeRender();
  const f=encodeURIComponent('sheets(properties(sheetId,title,gridProperties),data(rowData(values(userEnteredValue,formattedValue,dataValidation(condition(type))))))');
  const g=await sheetsReq(`/${M.sid}?ranges=${encodeURIComponent(maRef(M.title))}&includeGridData=true&fields=${f}`);
  const sh=g.sheets?.[0]; M.gid=sh.properties.sheetId; const c=maCfg(M.title); M.head=c.keep?0:c.head; M.keepCols=new Set((c.keepCols||[]).map(maColIdx));
  const rd=sh.data?.[0]?.rowData||[];
  M.cells=rd.map(r=>(r.values||[]).map(x=>{ const u=x.userEnteredValue||null; const form=u&&u.formulaValue!=null;
    return {v:x.formattedValue!=null?String(x.formattedValue):'', u, form, spill:!u&&x.formattedValue!=null, chk:x.dataValidation?.condition?.type==='BOOLEAN'}; }));
  // Última fila y columna con algo visible o escrito
  let lr=0, lc=0; M.cells.forEach((r,ri)=>r.forEach((x,ci)=>{ if((x.u&&!x.form)||x.v!==''){ lr=Math.max(lr,ri); lc=Math.max(lc,ci); } }));
  M.rows=Math.min(Math.max(lr+1, M.head+1)+5, sh.properties.gridProperties.rowCount);
  M.cols=Math.min(lc+1, sh.properties.gridProperties.columnCount);
  M.hdr=[]; for(let ci=0;ci<M.cols;ci++){ const h=M.head?(M.cells[M.head-1]?.[ci]?.v||''):''; M.hdr.push(h); }
  M.busy=''; M.err=''; maeRender();
}
const maeCell=(r,c)=>(MAE.cells[r]&&MAE.cells[r][c])||{v:'',u:null,form:false,spill:false,chk:false};
const maeKey=(r,c)=>r+','+c;
function maeVal(r,c){ const k=maeKey(r,c); return k in MAE.edits?MAE.edits[k]:maeCell(r,c).v; }
function maeEditable(r,c){ const x=maeCell(r,c); return r>=MAE.head&&!x.form&&!x.spill; }
function maeSel(r,c){ const prev=document.querySelector('#mae-grid td.sel'); if(prev) prev.classList.remove('sel');
  MAE.sel=[r,c]; const td=document.querySelector(`#mae-grid td[data-k="${maeKey(r,c)}"]`); if(td) td.classList.add('sel');
  const w=document.getElementById('mae-barwrap'); if(w) w.innerHTML=maeBar(); const ta=document.getElementById('mae-bar'); if(ta&&!ta.readOnly) ta.focus(); }
function maeBar(){ const M=MAE; if(!M||!M.sel||!M.cells) return '<div class="mae-bar empty">Tocá una celda para ver o editar su contenido completo.</div>';
  const [r,c]=M.sel; const x=maeCell(r,c); const ed=maeEditable(r,c); const lbl=`${colLetter(c)}${r+1}${M.hdr[c]?' · '+M.hdr[c]:''}`;
  return `<div class="mae-bar"><label for="mae-bar">${escHtml(lbl)}${x.form?' · fórmula (no se edita aquí)':x.spill?' · resultado de una fórmula':''}</label>
    <textarea id="mae-bar" ${ed?'':'readonly'} oninput="maeType(this.value)">${escHtml(x.form?x.u.formulaValue:maeVal(r,c))}</textarea></div>`; }
function maeType(v){ if(!MAE.sel) return; const [r,c]=MAE.sel; if(!maeEditable(r,c)) return; const k=maeKey(r,c);
  if(v===maeCell(r,c).v) delete MAE.edits[k]; else MAE.edits[k]=v;
  const td=document.querySelector(`#mae-grid td[data-k="${k}"]`); if(td){ td.textContent=v; td.classList.toggle('chg',k in MAE.edits); }
  maeCount(); }
function maeCheck(r,c,on){ const k=maeKey(r,c); const v=on?'TRUE':'FALSE'; const orig=String(maeCell(r,c).v).toUpperCase()==='TRUE'?'TRUE':'FALSE'; if(v===orig) delete MAE.edits[k]; else MAE.edits[k]=v; const td=document.querySelector(`#mae-grid td[data-k="${k}"]`); if(td) td.classList.toggle('chg',k in MAE.edits); maeCount(); }
function maeCount(){ const n=Object.keys(MAE.edits).length; const b=document.getElementById('mae-save'); if(b){ b.disabled=!n||!!MAE.busy; b.textContent=n?`Guardar ${n} cambio${n===1?'':'s'}`:'Sin cambios'; } const d=document.getElementById('mae-discard'); if(d) d.disabled=!n; }
function maeFilter(q){ MAE.q=q; maeRender(true); const i=document.querySelector('.mae-q'); if(i){ i.focus(); i.setSelectionRange(q.length,q.length); } }
function maeDiscard(){ if(!confirm('¿Descartar los cambios sin guardar?')) return; MAE.edits={}; maeRender(); }
async function maeSave(){
  const M=MAE; const keys=Object.keys(M.edits); if(!keys.length) return;
  M.busy='save'; maeRender(true);
  try{ const data=keys.map(k=>{ const [r,c]=k.split(',').map(Number); return {range:`${maRef(M.title)}!${colLetter(c)}${r+1}`, values:[[M.edits[k]]]}; });
    for(let i=0;i<data.length;i+=500) await sheetsReq(`/${M.sid}/values:batchUpdate`,'POST',{valueInputOption:'USER_ENTERED',data:data.slice(i,i+500)});
    M.edits={}; toast(`✓ ${keys.length} cambio${keys.length===1?'':'s'} guardado${keys.length===1?'':'s'} en «${M.title}»`,'success');
    await maeLoad();
    if(['Base','Maestro'].includes(M.title)){ try{ await loadCourses(); }catch(e){} }
  }catch(e){ M.busy=''; toast('No pude guardar: '+e.message,'error'); maeRender(true); }
}
// Agrega una fila al final copiando las fórmulas de la fila anterior
async function maeAddRow(){
  const M=MAE; if(Object.keys(M.edits).length&&!confirm('Primero guardo tus cambios pendientes. ¿Seguimos?')) return;
  if(Object.keys(M.edits).length) await maeSave();
  let last=-1; M.cells.forEach((r,ri)=>{ if(ri>=M.head&&r.some(x=>(x.u&&!x.form)||x.v!=='')) last=ri; });
  if(last<M.head){ toast('La hoja todavía no tiene filas: escribí directamente en la primera fila vacía',''); return; }
  M.busy='row'; maeRender(true);
  try{ const src=last, dst=last+1; const consts=(M.cells[src]||[]).map((x,ci)=>x.u&&!x.form?ci:-1).filter(ci=>ci>=0);
    await sheetsReq(`/${M.sid}:batchUpdate`,'POST',{requests:[
      {insertDimension:{range:{sheetId:M.gid,dimension:'ROWS',startIndex:dst,endIndex:dst+1},inheritFromBefore:true}},
      {copyPaste:{source:{sheetId:M.gid,startRowIndex:src,endRowIndex:src+1},destination:{sheetId:M.gid,startRowIndex:dst,endRowIndex:dst+1},pasteType:'PASTE_NORMAL'}},
      ...consts.map(ci=>({updateCells:{start:{sheetId:M.gid,rowIndex:dst,columnIndex:ci},rows:[{values:[maeCell(src,ci).chk?{userEnteredValue:{boolValue:false}}:{}]}],fields:'userEnteredValue'}}))]});
    await maeLoad(); maeSel(dst, consts[0]??0); toast('✓ Fila agregada','success');
  }catch(e){ M.busy=''; toast('No pude agregar la fila: '+e.message,'error'); maeRender(true); }
}
async function maeDelRow(r){
  const M=MAE; if(r<M.head) return; const lbl=(M.cells[r]||[]).map(x=>x.v).filter(Boolean).slice(0,2).join(' · ')||`fila ${r+1}`;
  if(!confirm(`¿Eliminar la fila ${r+1} (${lbl}) de «${M.title}»? Se borra en Google Sheets.`)) return;
  M.busy='row'; maeRender(true);
  try{ await sheetsReq(`/${M.sid}:batchUpdate`,'POST',{requests:[{deleteDimension:{range:{sheetId:M.gid,dimension:'ROWS',startIndex:r,endIndex:r+1}}}]});
    Object.keys(M.edits).forEach(k=>{ if(+k.split(',')[0]>=r) delete M.edits[k]; }); M.sel=null; await maeLoad(); toast('✓ Fila eliminada','success');
  }catch(e){ M.busy=''; toast('No pude eliminar la fila: '+e.message,'error'); maeRender(true); }
}
function closeSheetEditor(force){ if(!force&&MAE&&Object.keys(MAE.edits).length&&!confirm('Tenés cambios sin guardar. ¿Cerrar de todos modos?')) return; document.getElementById('modal-hoja').classList.remove('active'); MAE=null; }
function maeRender(keepScroll){
  const box=maeEl(); if(!box||!MAE) return; const M=MAE;
  const sc=document.getElementById('mae-scroll'); const st=keepScroll&&sc?[sc.scrollTop,sc.scrollLeft]:null;
  const url=`https://docs.google.com/spreadsheets/d/${M.sid}/edit${M.gid!=null?'#gid='+M.gid:''}`;
  let body='';
  if(M.err) body=`<div class="mae-msg err">${escHtml(M.err)}</div>`;
  else if(!M.cells) body=`<div class="mae-msg">Cargando la hoja…</div>`;
  else {
    const q=normTxt(M.q||'');
    const rowOk=r=>!q||r<M.head||(M.cells[r]||[]).some(x=>normTxt(x.v).includes(q));
    let h='<table id="mae-grid"><thead><tr><th class="rn"></th>';
    for(let c=0;c<M.cols;c++) h+=`<th title="${escHtml(M.hdr[c]||'')}"><span class="cl">${colLetter(c)}</span>${escHtml(M.hdr[c]||'')}</th>`;
    h+='</tr></thead><tbody>';
    for(let r=M.head;r<M.rows;r++){ if(!rowOk(r)) continue;
      h+=`<tr><th class="rn"><span>${r+1}</span><button class="mae-del" title="Eliminar la fila ${r+1}" aria-label="Eliminar la fila ${r+1}" onclick="maeDelRow(${r})">×</button></th>`;
      for(let c=0;c<M.cols;c++){ const x=maeCell(r,c), k=maeKey(r,c), v=maeVal(r,c); const sel=M.sel&&M.sel[0]===r&&M.sel[1]===c;
        const cls=[x.form||x.spill?'ro':'', k in M.edits?'chg':'', sel?'sel':'', M.keepCols&&M.keepCols.has(c)?'par':''].filter(Boolean).join(' ');
        if(x.chk&&!x.form) h+=`<td class="${cls} ck" data-k="${k}"><input type="checkbox" ${String(v).toUpperCase()==='TRUE'?'checked':''} onchange="maeCheck(${r},${c},this.checked)" aria-label="${colLetter(c)}${r+1}"></td>`;
        else h+=`<td class="${cls}" data-k="${k}" onclick="maeSel(${r},${c})" title="${escHtml(String(v).slice(0,300))}">${escHtml(String(v).slice(0,200))}</td>`; }
      h+='</tr>'; }
    h+='</tbody></table>';
    body=h;
  }
  const n=Object.keys(M.edits).length;
  box.innerHTML=`<div class="mae-top">
      <div class="mae-title"><select class="mae-sheet" aria-label="Hoja" onchange="openSheetEditor(this.value)">${(M.list.length?M.list:[M.title]).map(t=>`<option${t===M.title?' selected':''}>${escHtml(t)}</option>`).join('')}</select>
        <input class="mae-q" type="search" placeholder="Buscar en la hoja" value="${escHtml(M.q||'')}" oninput="maeFilter(this.value)" aria-label="Buscar en la hoja"></div>
      <div class="mae-acts"><a class="btn btn-ghost btn-sm" href="${url}" target="_blank" rel="noopener">Abrir en Sheets</a>
        <button class="btn btn-ghost btn-sm" ${M.busy?'disabled':''} onclick="maeAddRow()">+ Fila</button>
        <button class="btn btn-ghost btn-sm" ${M.busy?'disabled':''} onclick="maeLoad()">Recargar</button>
        <button class="btn btn-ghost btn-sm" id="mae-discard" ${n?'':'disabled'} onclick="maeDiscard()">Descartar</button>
        <button class="btn btn-primary btn-sm" id="mae-save" ${!n||M.busy?'disabled':''} onclick="maeSave()">${M.busy==='save'?'Guardando…':n?`Guardar ${n} cambio${n===1?'':'s'}`:'Sin cambios'}</button>
        <button class="mae-x" onclick="closeSheetEditor()" aria-label="Cerrar">×</button></div></div>
    <div id="mae-barwrap">${maeBar()}</div>
    <div class="mae-legend"><span class="ro">Gris: fórmula</span><span class="chg">Amarillo: cambio sin guardar</span>${M.keepCols&&M.keepCols.size?'<span class="par">Celeste: parámetros</span>':''}${M.busy==='load'||M.busy==='row'?'<span>Trabajando…</span>':''}</div>
    <div class="mae-scroll" id="mae-scroll">${body}</div>`;
  const sc2=document.getElementById('mae-scroll'); if(st&&sc2){ sc2.scrollTop=st[0]; sc2.scrollLeft=st[1]; }
}
