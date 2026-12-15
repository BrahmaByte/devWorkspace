export const walkthroughStyles = String.raw`
.walkthrough{position:fixed;right:1.5rem;top:6rem;z-index:50;width:min(24rem,calc(100vw - 2rem));max-height:calc(100vh - 8rem);overflow:auto;padding:1.4rem;border:1px solid var(--border);border-top:4px solid var(--accent);border-radius:16px;background:var(--panelGradient);box-shadow:var(--shadow)}
.walkthrough[hidden]{display:none}.walkthrough h2{margin:.7rem 0;font-size:1.2rem}.walkthrough p{line-height:1.6;color:var(--muted)}.walkthrough-progress{font-size:.8rem;color:var(--accent);font-weight:700}.walkthrough-actions{display:flex;justify-content:flex-end;gap:.5rem;margin-top:1.2rem}.walkthrough-actions button{border:1px solid var(--border);border-radius:8px;padding:.55rem .8rem;background:var(--panel2);color:var(--text)}.walkthrough-actions .walkthrough-next{background:var(--accent);color:var(--accentText);border-color:var(--accent)}.walkthrough-target{outline:2px dashed var(--accent);outline-offset:4px}
`;

export const walkthroughScript = String.raw`
const tourSteps=[
 {page:"home",title:"Review today's work",text:"Check sprint progress and select an issue to highlight it on the board. If Jira has more results, the card shows progress for the loaded tasks."},
 {page:"settings",title:"Connect your services",text:"Enter the Jira or Confluence site URL in Connections, or configure GitHub there. Enter credentials in the native VS Code prompts."},
 {page:"jira",title:"Filter the work board",text:"In Filter, choose Open sprints to add the active-sprint condition, then select Apply to fetch matches. Select an issue for details and use the back arrow to return."},
 {page:"calendar",title:"Plan your time and leave",text:"Select a date, time slot, or New entry to add a plan, holiday, or leave. Set allowances in Leave manager and check what's left in Leave balances."},
 {page:"settings",title:"Import a JSON calendar",text:"In Local JSON calendars, choose Meetings and events or Yearly holidays and select a file. On Calendar, open Filters to choose a source or refresh it."},
 {page:"workspace",title:"Open projects and repositories",text:"Add a folder in Project launcher and choose an IDE when opening it. In GitHub repositories, refresh, select an owner, and clone a repository into a local folder."},
 {page:"notes",title:"Write a note",text:"Use the new-note icon and start typing. Notes save automatically. Select an existing note to edit it."},
 {page:"knowledge",title:"Read and bookmark Confluence pages",text:"Search for a page and select a result to read it. Use Focus Reader for a full-screen view or the bookmark icon to save a reference in Notes."},
 {page:"search",title:"Find saved work",text:"Use Search to find notes, projects, commands, and cached Jira or Confluence entries. Select the back arrow or press Escape to return to the previous page."}
];
// Keep these highlights aligned with the published version's release notes.
const updateSteps=[
 {page:"home",title:"Check sprint progress",text:"Open Recent Jira tasks to see the sprint deadline and how much assigned work is left. When Jira has more results, the card labels the count as partial."},
 {page:"jira",title:"Filter to active sprints",text:"In Filter, choose Open sprints, then select Apply. The filter works on an empty board and keeps any existing active-sprint condition."},
 {page:"search",title:"Return from Search",text:"Select the back arrow or press Escape to return to the previous page. Hover over dashboard buttons for a description of each action."}
];
const walkthroughPanel=document.createElement("section"),walkthroughProgress=document.createElement("div"),walkthroughTitle=document.createElement("h2"),walkthroughText=document.createElement("p"),walkthroughActions=document.createElement("div");
walkthroughPanel.className="walkthrough";walkthroughPanel.hidden=true;walkthroughPanel.tabIndex=-1;walkthroughPanel.setAttribute("role","region");walkthroughPanel.setAttribute("aria-labelledby","walkthrough-title");walkthroughTitle.id="walkthrough-title";walkthroughProgress.className="walkthrough-progress";walkthroughProgress.setAttribute("aria-live","polite");walkthroughActions.className="walkthrough-actions";
const guideControl=(label,action)=>{const control=document.createElement("button");control.type="button";control.textContent=label;control.title=label;control.setAttribute("aria-label",label);control.addEventListener("click",action);return control};
let walkthroughSteps=tourSteps,walkthroughIndex=0,walkthroughVersion="",walkthroughOriginalPage="home",walkthroughKind="tour";
const guideNavigate=page=>{flushAutosave();selectPage(page);vscode.postMessage({type:"navigation.select",page})};
const clearGuideTarget=()=>document.querySelectorAll(".walkthrough-target").forEach(element=>element.classList.remove("walkthrough-target"));
const closeWalkthrough=()=>{walkthroughPanel.hidden=true;clearGuideTarget();guideNavigate(walkthroughOriginalPage);guideReplay.focus()};
const showGuideStep=()=>{const step=walkthroughSteps[walkthroughIndex];clearGuideTarget();guideNavigate(step.page);const target=document.querySelector('[data-page="'+step.page+'"]');target?.classList.add("walkthrough-target");walkthroughProgress.textContent=(walkthroughKind==="update"?"What's new · ":"Starter guide · ")+walkthroughVersion+" · "+(walkthroughIndex+1)+" of "+walkthroughSteps.length;walkthroughTitle.textContent=step.title;walkthroughText.textContent=step.text;guideBack.disabled=walkthroughIndex===0;guideNext.textContent=walkthroughIndex===walkthroughSteps.length-1?"Finish":"Next";guideNext.title=guideNext.textContent;guideNext.setAttribute("aria-label",guideNext.textContent);walkthroughPanel.hidden=false;walkthroughPanel.focus()};
const guideSkip=guideControl("Skip",closeWalkthrough),guideBack=iconButton("back","Previous guide step",()=>{if(walkthroughIndex>0){walkthroughIndex--;showGuideStep()}}),guideNext=guideControl("Next",()=>{if(walkthroughIndex===walkthroughSteps.length-1)closeWalkthrough();else{walkthroughIndex++;showGuideStep()}});guideNext.className="walkthrough-next";walkthroughActions.append(guideSkip,guideBack,guideNext);walkthroughPanel.append(walkthroughProgress,walkthroughTitle,walkthroughText,walkthroughActions);document.body.append(walkthroughPanel);
const guideReplay=iconButton("help","Show starter guide",()=>vscode.postMessage({type:"walkthrough.open"}));guideReplay.id="walkthrough-replay";document.querySelector(".header-tools").append(guideReplay);
document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!walkthroughPanel.hidden&&!document.querySelector("dialog[open]")){event.preventDefault();closeWalkthrough()}});
window.addEventListener("message",event=>{const message=event.data;if(message?.type!=="walkthrough.state"||!["tour","update"].includes(message.mode)||typeof message.version!=="string"||message.version.length>50)return;if(walkthroughPanel.hidden)walkthroughOriginalPage=document.querySelector("[data-view]:not([hidden])")?.dataset.view||"home";walkthroughSteps=message.mode==="update"?updateSteps:tourSteps;walkthroughKind=message.mode;walkthroughVersion=message.version;walkthroughIndex=0;showGuideStep()});
`;
