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
function renderRehearsalAccess(){
 const form=document.getElementById('rehearsalJoin');
 form.hidden=!rehearsalsActive()||rehearsalState.member;
 document.getElementById('rehearsalJoinFields').hidden=!rehearsalState.vk;
 document.getElementById('rehearsalJoinHint').textContent=rehearsalState.vk?'Введи код клуба, чтобы увидеть имена и записаться.':'Войди через ВК, чтобы открыть расписание участников клуба.';
 const settings=document.getElementById('rehearsalSettings');
 settings.hidden=!(isAdmin&&typeof rehearsalState.hasInvite==='boolean');
 if(settings.hidden){settings.dataset.dirty='';settings.reset();delete document.getElementById('rehearsalNewInvite').dataset.pending;document.getElementById('rehearsalSettingsStatus').textContent='';return}
 if(!settings.dataset.dirty){
  document.getElementById('rehearsalEnabled').checked=rehearsalsActive();
 }
}
async function joinRehearsals(event){
 event.preventDefault();const input=document.getElementById('rehearsalInvite');
 if(await mutate('rehearsal_join',{invite:input.value.trim()}))input.value='';
}
function generateRehearsalInvite(){
 const invite=Array.from(crypto.getRandomValues(new Uint8Array(12)),x=>x.toString(16).padStart(2,'0')).join('');
 const input=document.getElementById('rehearsalNewInvite');input.value=invite;input.dataset.pending='true';
 document.getElementById('rehearsalSettings').dataset.dirty='true';
 document.getElementById('rehearsalSettingsStatus').textContent='Новый код начнёт действовать после сохранения. Уже вступившим участникам код повторно не нужен.';
}
async function saveRehearsalSettings(event){
 event.preventDefault();const form=event.currentTarget,invite=document.getElementById('rehearsalNewInvite');
 const payload={enabled:document.getElementById('rehearsalEnabled').checked,...(invite.dataset.pending?{invite:invite.value}:{})};
 if(await mutate('rehearsal_config',payload)){
  delete form.dataset.dirty;delete invite.dataset.pending;
  document.getElementById('rehearsalSettingsStatus').textContent='Настройки сохранены.'+(invite.value?' Код можно передать участникам клуба.':'');
  renderRehearsalAccess();
 }
}
