(()=>{const vscode=acquireVsCodeApi(),savedState=vscode.getState()||{},status=document.querySelector(".status");let jiraSyncPending=false,jiraDisplayName="";
/* @slot jiraScript */
/* @slot jiraDetailScript */
/* @slot knowledgeReaderScript */
/* @slot jiraReaderScript */
/* @slot searchScript */
const setIntegrationMessage=(provider,message)=>{const target=document.querySelector("#"+provider+"-settings-message");target.textContent=message};window.addEventListener("message",event=>{const message=event.data;if(message?.type==="integration.error"&&(message.provider==="jira"||message.provider==="confluence")&&typeof message.message==="string")setIntegrationMessage(message.provider,message.message);else if(message?.type==="jira.state")setIntegrationMessage("jira",message.state?.message||"");else if(message?.type==="confluence.state")setIntegrationMessage("confluence",message.state?.message||"")});["jira","confluence"].forEach(provider=>document.querySelector("#"+provider+"-form").addEventListener("submit",()=>setIntegrationMessage(provider,"Connecting…"),{capture:true}));
const setTheme=theme=>{const safeTheme=theme==="dark"?"dark":"light";document.documentElement.dataset.theme=safeTheme;const toggle=document.querySelector("#theme-toggle"),isLight=safeTheme==="light",label=isLight?"Switch to dark mode":"Switch to light mode";toggle.setAttribute("aria-label",label);toggle.title=label;toggle.setAttribute("aria-pressed",String(isLight));toggle.querySelector("use").setAttribute("href",isLight?"#i-moon":"#i-sun");savedState.theme=safeTheme;vscode.setState(savedState)};const updateClock=()=>{const now=new Date(),hour=now.getHours();document.querySelector("#greeting").textContent=(hour<12?"Good morning":hour<18?"Good afternoon":"Good evening")+(jiraDisplayName?", "+jiraDisplayName:"");document.querySelector("#clock").textContent=new Intl.DateTimeFormat(undefined,{weekday:"short",month:"short",day:"2-digit",hour:"numeric",minute:"2-digit"}).format(now)};
/* @slot buttonsScript */
/* @slot workspaceScript */
/* @slot dashboardInteractionsScript */
/* @slot homeScript */
const cardOrderKey=parent=>(parent.closest("[data-view]")?.dataset.view||"global")+":"+parent.className;const persistCardOrder=parent=>{const order=[...parent.querySelectorAll(":scope > .layout-card")].map(item=>item.dataset.layoutId);savedState.cardOrder={...(savedState.cardOrder||{}),[cardOrderKey(parent)]:order};vscode.setState(savedState)};const initializeCardLayouts=()=>{const layouts=savedState.cardLayouts||{},cards=[...document.querySelectorAll(".dashboard-card,.workspace-panel,.jira-card,.notes-app,.settings-category")],legacyCards=cards.filter(card=>!card.matches(".settings-category")&&card.closest("[data-view]")?.dataset.view!=="calendar");cards.forEach(card=>{if(card.dataset.layoutReady||card.matches(".settings-grid .jira-card"))return;const page=card.closest("[data-view]")?.dataset.view||"global",key=card.id||page+"-card-"+legacyCards.indexOf(card),parent=card.parentElement;card.dataset.layoutId=key;card.dataset.layoutReady="true";card.classList.add("layout-card");const saved=layouts[key];if(saved){if(typeof saved.width==="string"&&/^\d+(?:\.\d+)?px$/.test(saved.width))card.style.width=saved.width;if(typeof saved.height==="string"&&/^\d+(?:\.\d+)?px$/.test(saved.height)){if(page==="home")card.style.setProperty("--saved-card-height",saved.height);else card.style.height=saved.height}}const heading=card.querySelector(".dashboard-card-header,.settings-category-header,h2,.notes-browser-header");if(heading){const handle=iconButton("grip","Drag to rearrange card",()=>{});handle.classList.add("layout-drag-handle");handle.draggable=true;handle.addEventListener("dragstart",event=>{event.stopPropagation();card.classList.add("dragging");event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",key)});handle.addEventListener("dragend",()=>{card.classList.remove("dragging");persistCardOrder(parent)});handle.addEventListener("keydown",event=>{const backward=event.key==="ArrowUp"||event.key==="ArrowLeft",forward=event.key==="ArrowDown"||event.key==="ArrowRight";if(!backward&&!forward)return;event.preventDefault();const sibling=backward?card.previousElementSibling:card.nextElementSibling;if(!sibling?.classList.contains("layout-card"))return;parent.insertBefore(card,backward?sibling:sibling.nextSibling);persistCardOrder(parent);handle.focus()});heading.append(handle)}if(!parent.dataset.layoutDropReady){parent.dataset.layoutDropReady="true";parent.addEventListener("dragover",event=>{const dragging=document.querySelector(".layout-card.dragging"),target=event.target instanceof Element?event.target.closest(".layout-card"):undefined;if(!dragging||!target||target===dragging||target.parentElement!==parent)return;event.preventDefault();const box=target.getBoundingClientRect(),sameRow=Math.abs(event.clientY-(box.top+box.height/2))<=box.height/2,after=sameRow?event.clientX>box.left+box.width/2:event.clientY>box.top+box.height/2;parent.insertBefore(dragging,after?target.nextSibling:target)});parent.addEventListener("drop",event=>{event.preventDefault();persistCardOrder(parent)})}card.addEventListener("pointerdown",event=>{const box=card.getBoundingClientRect();if(event.button!==0||event.clientX<box.right-20||event.clientY<box.bottom-20)return;const before={width:card.style.width,height:card.style.height};const finish=()=>{window.removeEventListener("pointerup",finish);if(before.width===card.style.width&&before.height===card.style.height)return;const resizedHeight=card.style.height;if(page==="home"&&/^\d+(?:\.\d+)?px$/.test(resizedHeight)){card.style.setProperty("--saved-card-height",resizedHeight);card.style.removeProperty("height")}savedState.cardLayouts={...(savedState.cardLayouts||{}),[key]:{width:card.style.width,height:resizedHeight}};vscode.setState(savedState)};window.addEventListener("pointerup",finish,{once:true})})});const parents=new Set(cards.filter(card=>card.classList.contains("layout-card")).map(card=>card.parentElement));parents.forEach(parent=>{const order=savedState.cardOrder?.[cardOrderKey(parent)];if(Array.isArray(order))order.forEach(id=>{const card=[...parent.children].find(item=>item.dataset?.layoutId===id);if(card)parent.append(card)})})};
initializeCardLayouts();
window.addEventListener("message",event=>{const message=event.data;if(message?.type==="jira.local.state"){renderJira({...latestJiraState||message.state,localCards:message.state.localCards},true);return}if(message?.type==="jira.state"){receiveJiraQuery(message.state);const more=document.querySelector("#jira-more"),pageStatus=document.querySelector("#jira-page-status");more.hidden=!message.state.hasMore||!!message.state.resultLimitReached;more.disabled=false;pageStatus.hidden=!message.state.resultLimitReached;pageStatus.textContent=message.state.resultLimitReached?"Board limit reached. Refine the JQL to see other issues.":""}else if(message?.type==="protocol.error")document.querySelector("#jira-more").disabled=false});
document.querySelector("#jira-more").addEventListener("click",event=>{event.currentTarget.disabled=true;vscode.postMessage({type:"jira.more"})});
/* @slot notesScript */
const showError = () => {
  status.textContent = "Work Deck encountered an error.";
  status.dataset.error = "true";
};
/* @slot navigationScript */
const selectPage = createNavigation({
  document,
  flushAutosave: notesController.flushAutosave,
  send: (message) => vscode.postMessage(message),
});

/* @slot calendarScript */
/* @slot jsonCalendarScript */
/* @slot githubScript */
/* @slot walkthroughScript */
/* @slot userEnvironmentScript */
/* @slot dashboardZoomScript */
setTheme(savedState.theme);updateClock();window.setInterval(updateClock,1000);document.querySelector("#theme-toggle").addEventListener("click",()=>setTheme(document.documentElement.dataset.theme==="dark"?"light":"dark"));window.addEventListener("error",showError);window.addEventListener("unhandledrejection",showError);
/* @slot hostMessagesScript */
/* @slot jiraActionsScript */


/* @slot settingsScript */
vscode.postMessage({type:"shell.ready"})})();
