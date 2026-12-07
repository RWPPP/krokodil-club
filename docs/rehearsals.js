let rehearsalState={};
function rehearsalsActive(){return rehearsalState.enabled===true}
function canChooseRehearsal(){return !rehearsalsActive()||rehearsalState.member===true}
function rehearsalCapacity(s,inst){return inst==='drums'?1:capacity(s,inst)}
function drawRehearsalDetails(el,s){
 if(!rehearsalState.member||!onlineReady)return;
 const roster=Array.isArray(rehearsalState.roster)?rehearsalState.roster:[];
 for(const instrument of s.type==='drums'?['drums']:Object.keys(BASE)){
  const free=Math.max(0,rehearsalCapacity(s,instrument)-booked(s,instrument));
  const names=roster.filter(x=>x.slotId===s.id&&x.instrument===instrument).map(x=>x.name);
  const line=document.createElement('div');line.className='capacity rehearsal-detail';
  line.textContent=INSTR[instrument]+': '+(names.length?names.join(', ')+' · ':'')+(free?'Свободно мест: '+free:'Мест нет');
  el.append(line);
 }
}
function renderRehearsalSettings(){
 const settings=document.getElementById('rehearsalSettings');
 settings.hidden=!(isAdmin&&typeof rehearsalState.enabled==='boolean');
 if(settings.hidden){delete settings.dataset.dirty;settings.reset();document.getElementById('rehearsalSettingsStatus').textContent='';return}
 if(!settings.dataset.dirty)document.getElementById('rehearsalEnabled').checked=rehearsalsActive();
}
async function saveRehearsalSettings(event){
 event.preventDefault();const form=event.currentTarget;
 if(await mutate('rehearsal_config',{enabled:document.getElementById('rehearsalEnabled').checked})){
  delete form.dataset.dirty;
  document.getElementById('rehearsalSettingsStatus').textContent='Настройки сохранены.';
  renderRehearsalSettings();
 }
}
