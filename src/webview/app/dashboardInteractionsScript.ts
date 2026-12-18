import { defaultJiraBoardJql } from "../../domain/jira/models";

export const dashboardInteractionsStyles = String.raw`
.jira-board-toolbar{align-items:center;display:flex;flex-wrap:wrap;gap:.6rem;padding:.8rem 1rem 0;position:relative}
.jira-board-toolbar>input{background:var(--panel2);border:1px solid var(--border);border-radius:.5rem;color:var(--text);min-width:0;padding:.6rem;width:min(18rem,100%)}
.jira-filter-menu>summary{align-items:center;background:var(--panel2);border:1px solid var(--border);border-radius:.5rem;cursor:pointer;display:flex;gap:.4rem;list-style:none;padding:.6rem;color:var(--text)}
.jira-filter-menu>summary::-webkit-details-marker{display:none}.jira-filter-menu[open]>summary{border-color:var(--accent);color:var(--accent)}
.jira-filter-popover{background:var(--panel);border:1px solid var(--border);border-radius:.6rem;box-shadow:var(--shadow);display:grid;grid-template-columns:minmax(6rem,9rem) minmax(0,1fr);left:1rem;max-width:calc(100% - 2rem);position:absolute;top:calc(100% + .4rem);width:32rem;z-index:30}
.jira-filter-fields{border-right:1px solid var(--border);display:flex;flex-direction:column;padding:.5rem}.jira-filter-fields button{background:transparent;border:0;border-radius:.4rem;color:var(--text);padding:.6rem;text-align:left}.jira-filter-fields button[aria-pressed="true"]{background:var(--hover);color:var(--accent)}
.jira-filter-options{max-height:18rem;overflow:auto;padding:1rem;min-width:0}.jira-filter-options h3{margin:0 0 .8rem;font-size:.85rem}.jira-filter-options label{align-items:center;display:flex;gap:.5rem;padding:.4rem 0;overflow-wrap:anywhere}.jira-filter-options input{width:auto;flex:0 0 auto}.jira-filter-note{border-top:1px solid var(--border);color:var(--muted);font-size:.7rem;grid-column:1/-1;margin:0;padding:.65rem}
.jira-filter-popover #jira-filter-clear{background:transparent;border:0;border-radius:.4rem;color:var(--accent);margin:.5rem;padding:.6rem}.jira-filter-popover button:hover{background:var(--hover)}.jira-filter-options input{accent-color:var(--accent)}.jira-filter-menu>summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.jira-filter-count{color:var(--muted);font-size:.75rem}
.url-group-detail-header{justify-content:flex-end}
.jira-issue.jira-highlighted{outline:2px solid var(--accent);outline-offset:2px;background:color-mix(in srgb,var(--accent) 12%,var(--panel2))}
.url-group-summary{grid-template-columns:minmax(0,1fr) auto 2.2rem}
.url-group-summary>.icon-button{align-items:center;display:flex;height:2.2rem;justify-content:center;justify-self:end;padding:0;width:2.2rem;min-width:2.2rem}
.page>.dashboard-grid,.page>.workspace-grid,.page>.settings-grid,.page>.knowledge-app{margin-top:0}
.settings-grid{display:block;margin:0 auto;max-width:72rem;container:settings / inline-size}
.settings-surface,.settings-category-body{display:grid;grid-template-columns:minmax(0,1fr)}
.settings-surface{gap:.85rem}
.settings-category{--settings-tone:#3378e6;--settings-inset:1.1rem;min-width:0;background:var(--panelGradient);border:1px solid color-mix(in srgb,var(--settings-tone) 30%,var(--border));border-inline-start:4px solid var(--settings-tone);border-radius:.75rem;box-shadow:var(--shadow);overflow:hidden}
.settings-category.layout-card{resize:none}
.settings-category[data-tone="development"]{--settings-tone:#22a284}
.settings-category[data-tone="network"]{--settings-tone:#d8891f}
.settings-category-header{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;column-gap:.6rem;background:linear-gradient(90deg,color-mix(in srgb,var(--settings-tone) 13%,transparent),transparent);border-bottom:1px solid color-mix(in srgb,var(--settings-tone) 25%,var(--border));padding:.7rem var(--settings-inset)}
.settings-category-header h2{color:var(--settings-tone);font-size:.8rem;letter-spacing:.06em;margin:0 0 .15rem;text-transform:uppercase}
.settings-category-header p{grid-column:1;font-size:.74rem;margin:0;overflow-wrap:anywhere}
.settings-category-header .layout-drag-handle{grid-column:2;grid-row:1/3;margin:0}
.settings-category-body>.jira-card{min-width:0;min-height:0;background:transparent;border:0;border-radius:0;box-shadow:none;padding:.85rem var(--settings-inset);width:100%}
.settings-category-body>.jira-card+.jira-card{border-top:1px solid var(--border)}
.settings-category-body>.jira-card>h2{background:none;border:0;font-size:.86rem;letter-spacing:0;padding:0;margin:0 0 .6rem;text-transform:none}
.settings-category-body .jira-form{grid-template-columns:minmax(0,1fr);padding:0 0 .65rem}
.settings-category-body .jira-form input{min-width:0;width:100%}
.settings-category-body .jira-controls,.settings-category-body .github-settings-actions,.settings-category-body .ide-settings-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;padding:0}
.settings-category-body .jira-summary,.settings-category-body .settings-error{overflow-wrap:anywhere;padding:0;margin:0 0 .6rem}
.settings-category-body .jira-summary:empty,.settings-category-body .settings-error:empty{display:none}
.settings-category-body .jira-controls.jira-summary{margin:0}
.settings-category-body .workspace-list,.settings-category-body .ide-settings-list{min-width:0;padding:0;margin:0 0 .6rem}
.settings-category-body .ide-settings-list{display:grid;gap:.45rem}
@container settings (max-width:420px){.settings-category{--settings-inset:.7rem}}
.app{grid-template-rows:3.75rem minmax(0,1fr)}.app-header{min-height:3.75rem}.dashboard-card-header{margin-bottom:.35rem;padding:.7rem .9rem}.workspace-panel>h2,.jira-card>h2{padding:.72rem .9rem}.dashboard-grid>.dashboard-card{height:auto;min-height:var(--saved-card-height,20rem)}
.notes-browser-title{justify-content:flex-end}
.layout-card:has(#home-jira){overflow:hidden}
#home-jira{gap:.35rem;max-width:100%;min-width:0;overflow:hidden;padding:0 .85rem .85rem}
#home-jira .home-row{max-width:100%;min-width:0;overflow:hidden;padding:.5rem .6rem}
#home-jira .home-row-copy{flex:1;max-width:100%}
#home-jira [data-status="todo"]{--jira-status-color:#e5484d}
#home-jira [data-status="in_progress"]{--jira-status-color:#e49326}
#home-jira [data-status="done"]{--jira-status-color:#43a754}
#home-jira .home-row[data-status]{border-inline-start:3px solid var(--jira-status-color)}
.home-jira-legend{display:flex;flex-wrap:wrap;gap:.25rem .65rem;margin:0;padding:0;list-style:none;color:var(--muted);font-size:.73rem}
.home-jira-legend li{display:flex;align-items:center;gap:.3rem}
.home-jira-legend li::before{content:"";width:.55rem;height:.55rem;flex:none;border-radius:50%;background:var(--jira-status-color)}
#home-jira .home-row[data-status="done"] strong{text-decoration:line-through}
.home-sprint{display:grid;gap:.7rem;padding:.8rem;border:1px solid var(--border);border-inline-start:3px solid var(--accent);border-radius:.6rem;background:var(--panel);min-width:0;margin-bottom:.2rem}
.home-sprint-heading,.home-sprint-label{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:.15rem .5rem}
.home-sprint-heading strong{font-size:.94rem;overflow-wrap:anywhere}
.home-sprint-heading time{font-size:.78rem;color:var(--muted);overflow-wrap:anywhere}
.home-sprint-metrics{display:grid;gap:.5rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr))}
.home-sprint-metric{display:grid;align-content:space-between;gap:.35rem;min-width:0;padding:.5rem .6rem;background:var(--panel2);border-radius:.45rem}
.home-sprint-label{font-size:.78rem;color:var(--text);overflow-wrap:anywhere}
.home-sprint-label span{font-weight:650}
.home-sprint progress{display:block;width:100%;height:.65rem;border:0;border-radius:999px;overflow:visible;appearance:none;background:var(--panel);box-shadow:inset 0 0 0 1px var(--border)}
.home-sprint [data-tone="time"]{--sprint-color:#20b568}
.home-sprint [data-tone="soon"]{--sprint-color:#eda521}
.home-sprint [data-tone="late"]{--sprint-color:#ef4848}
.home-sprint [data-tone="tasks"]{--sprint-color:#3987f7}
.home-sprint progress::-webkit-progress-bar{background:transparent}
.home-sprint progress::-webkit-progress-value{background:var(--sprint-color);border-radius:999px;box-shadow:0 0 7px color-mix(in srgb,var(--sprint-color) 42%,transparent)}

.jira-reader-content .jira-workflow{max-width:70rem;margin:0 auto 1rem}.jira-workflow{align-items:end;background:var(--panel2);border:1px solid var(--border);border-radius:.65rem;display:grid;gap:.75rem;grid-template-columns:minmax(12rem,1fr) auto minmax(12rem,1fr) auto;padding:1rem}.jira-workflow[hidden]{display:none}.jira-workflow label{color:var(--muted);display:grid;font-size:.72rem;gap:.35rem}.jira-workflow select{background:var(--panel);border:1px solid var(--border);border-radius:.45rem;color:var(--text);min-width:0;padding:.6rem}.jira-workflow-message{color:var(--muted);font-size:.75rem;grid-column:1/-1;margin:0}
@media(max-width:800px){.jira-workflow{grid-template-columns:1fr auto}}
@media(max-width:720px){.app{display:grid;grid-template-columns:3.5rem minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}.app>aside{height:calc(100vh / var(--dashboard-zoom,1));top:0}.app>aside nav{grid-template-columns:1fr}.nav-label{display:none}aside button{padding:.65rem}.app-header{flex-wrap:wrap;height:auto;gap:.4rem;padding:.6rem}.header-tools{max-width:6rem}main{padding:.6rem}.dashboard-grid,.workspace-grid,.settings-grid{grid-template-columns:minmax(0,1fr)}.jira-board{grid-template-columns:minmax(0,1fr)}.notes-app{grid-template-columns:minmax(7rem,1fr) minmax(0,2fr)}.sidebar-brand img{max-width:2rem}.layout-card{min-width:0}}
`;

export const dashboardInteractionsScript = String.raw`
const fullscreenToggle=iconButton("focus","Toggle full-screen focus mode",()=>vscode.postMessage({type:"shell.fullscreen"}));fullscreenToggle.id="fullscreen-toggle";document.querySelector(".header-tools").append(fullscreenToggle);
let urlGroupEditingId,highlightedJiraIssue,latestJiraState;
const jiraFilterFields={openSprints:"Open sprints",project:"Project",parentKey:"Parent",assignee:"Assignee",status:"Status",issueType:"Work type",labels:"Labels"};
let jiraBoardSearch="",jiraBoardSelections={},jiraActiveField;
const jiraQueryInput=document.querySelector("#jira-search-query");
let jiraFilterBase,jiraQueryDraft=false,jiraSubmittedQuery;
const jiraDefaultQuery=${JSON.stringify(defaultJiraBoardJql)};
const jiraJqlFields={project:"project",parentKey:"parent",assignee:"assignee",status:"status",issueType:"issuetype",labels:"labels"};
const jiraOpenSprintClause="sprint in openSprints()";
const quoteJiraValue=value=>'"'+value.replace(/[\r\n\0]/gu," ").replace(/["\\]/gu,"\\$&")+'"';
function jiraRequiresOpenSprint(predicate){
  const tokens=predicate.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[a-z][\w]*|[^\s]/giu)||[];
  const requiresOpenSprint=part=>{
    let depth=0,start=0,wrapped=part[0]==="(";
    const conjuncts=[];
    for(const [index,token] of part.entries()){
      if(token==="(")depth++;
      else if(token===")"){
        depth--;
        if(depth===0&&wrapped){
          if(index===part.length-1)return requiresOpenSprint(part.slice(1,-1));
          wrapped=false;
        }
      }else if(depth===0&&token.toLowerCase()==="or")return false;
      else if(depth===0&&token.toLowerCase()==="and"){
        conjuncts.push(part.slice(start,index));
        start=index+1;
      }
    }
    if(!conjuncts.length)
      return /^(?:sprint|"sprint"|'sprint') in opensprints \( \)$/iu.test(part.join(" "));
    return [...conjuncts,part.slice(start)].some(requiresOpenSprint);
  };
  return requiresOpenSprint(tokens);
}
function buildJiraFilterQuery(base, selections, issues){
  const query=base.trim()||jiraDefaultQuery;
  const order=[...query.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(\border\s+by\b)/giu)].find(match=>match[1]);
  const predicate=(order?query.slice(0,order.index):query).trim();
  const clauses=[];
  for(const [field,values] of Object.entries(selections)){
    if(!values.length)continue;
    if(field==="openSprints"){
      if(!jiraRequiresOpenSprint(predicate))clauses.push(jiraOpenSprintClause);
      continue;
    }
    if(!Object.hasOwn(jiraJqlFields,field))continue;
    const jqlField=jiraJqlFields[field];
    const empty=field==="assignee"?"Unassigned":"Not set";
    const allowsEmpty=field!=="project"&&field!=="status"&&field!=="issueType";
    const selected=values.filter(value=>!allowsEmpty||value!==empty);
    const resolved=field==="assignee"?selected.flatMap(name=>{
      const ids=issues.filter(issue=>issue.assignee===name).map(issue=>issue.assigneeId).filter(Boolean);
      return ids.length?ids:[name];
    }):selected;
    const alternatives=[];
    if(resolved.length)alternatives.push(jqlField+" in ("+[...new Set(resolved)].map(quoteJiraValue).join(", ")+")");
    if(allowsEmpty&&values.includes(empty))alternatives.push(jqlField+" IS EMPTY");
    if(alternatives.length)clauses.push(alternatives.length===1?alternatives[0]:"("+alternatives.join(" OR ")+")");
  }
  if(!clauses.length)return selections.openSprints?.length?query:base;
  return [predicate?"("+predicate+")":"",...clauses].filter(Boolean).join(" AND ")+(order?" "+query.slice(order.index):"");
}
function updateJiraFilterQuery(){
  jiraFilterBase??=jiraQueryInput.value;
  jiraQueryInput.value=buildJiraFilterQuery(jiraFilterBase,jiraBoardSelections,latestJiraState?.issues||[]);
  jiraQueryDraft=true;
  if(!Object.values(jiraBoardSelections).some(values=>values.length))jiraFilterBase=undefined;
}
function resetJiraFieldSelections(){
  jiraFilterBase=undefined;
  jiraBoardSelections={};
  renderJiraFieldOptions();
  refreshJiraBoardFilters();
}
jiraQueryInput.addEventListener("input",()=>{
  jiraQueryDraft=true;
  if(jiraFilterBase!==undefined)resetJiraFieldSelections();
});
function submitJiraQuery(){
  const query=jiraQueryInput.value.trim();
  if(query.length>jiraQueryInput.maxLength){
    document.querySelector("#jira-message").textContent="JQL is too long. Clear a filter or shorten the query, then apply again.";
    return;
  }
  jiraSubmittedQuery=query;
  vscode.postMessage({type:"jira.search",query});
}
function receiveJiraQuery(state){
  if(!state.connection){
    jiraFilterBase=undefined;
    jiraQueryDraft=false;
    jiraSubmittedQuery=undefined;
  }
  if(typeof state.filter!=="string")return;
  if(jiraSubmittedQuery===state.filter){
    jiraSubmittedQuery=undefined;
    if(jiraQueryInput.value.trim()===state.filter)jiraQueryDraft=false;
  }
  if(!jiraQueryDraft)jiraQueryInput.value=state.filter;
}
function jiraFieldValues(issue,field){const value=issue[field];if(typeof value==="string"&&value)return [value];if(Array.isArray(value)&&value.length)return value;if(field==="assignee")return ["Unassigned"];return field==="parentKey"||field==="labels"?["Not set"]:[]}
function jiraBoardMatches(issue,local=false){if(jiraBoardSearch&&!((issue.key||"")+" "+issue.summary).toLowerCase().includes(jiraBoardSearch))return false;return Object.entries(jiraBoardSelections).every(([field,values])=>field==="openSprints"||!values.length||(!local||field==="status")&&values.some(value=>jiraFieldValues(issue,field).includes(value)))}
function jiraFilteredIssues(issues){return issues.filter(issue=>jiraBoardMatches(issue))}
function renderJiraFieldOptions(){
  const options=document.querySelector("#jira-filter-options"),field=jiraActiveField;
  options.replaceChildren();
  if(!field){options.textContent="Select a field to start creating a filter.";return}
  const heading=document.createElement("h3");
  heading.textContent=jiraFilterFields[field];
  options.append(heading);
  const selectedValues=jiraBoardSelections[field]||[];
  const values=field==="openSprints"?["Open sprints"]:[...new Set([...(latestJiraState?.issues||[]).flatMap(issue=>jiraFieldValues(issue,field)),...selectedValues])].sort((a,b)=>a.localeCompare(b));
  if(!values.length){
    const empty=document.createElement("p");
    empty.textContent="No values in the loaded board. Apply JQL or sync Jira first.";
    options.append(empty);
  }
  values.forEach(value=>{
    const label=document.createElement("label"),checkbox=document.createElement("input"),text=document.createElement("span");
    checkbox.type="checkbox";
    checkbox.checked=selectedValues.includes(value);
    text.textContent=value;
    checkbox.addEventListener("change",()=>{
      const selected=new Set(jiraBoardSelections[field]||[]);
      if(checkbox.checked)selected.add(value);
      else selected.delete(value);
      jiraBoardSelections[field]=[...selected];
      refreshJiraBoardFilters();
      updateJiraFilterQuery();
    });
    label.append(checkbox,text);
    options.append(label);
  });
}
function refreshJiraBoardFilters(){highlightedJiraIssue=undefined;const count=Object.values(jiraBoardSelections).filter(values=>values.length).length;document.querySelector("#jira-filter-count").textContent=count?count+" active":"";if(latestJiraState)renderJira(latestJiraState,true)}
Object.entries(jiraFilterFields).forEach(([field,label])=>{const button=document.createElement("button");button.type="button";button.textContent=label;button.title="Filter by "+label.toLowerCase();button.setAttribute("aria-pressed","false");button.addEventListener("click",()=>{jiraActiveField=field;if(field==="openSprints"&&!jiraBoardSelections.openSprints?.length){jiraBoardSelections.openSprints=["Open sprints"];updateJiraFilterQuery();refreshJiraBoardFilters()}document.querySelectorAll("#jira-filter-fields button").forEach(item=>item.setAttribute("aria-pressed",String(item===button)));renderJiraFieldOptions()});document.querySelector("#jira-filter-fields").append(button)});
document.querySelector("#jira-board-search").addEventListener("input",event=>{jiraBoardSearch=event.target.value.trim().toLowerCase();refreshJiraBoardFilters()});
document.querySelector("#jira-filter-clear").addEventListener("click",()=>{jiraBoardSearch="";jiraBoardSelections={};document.querySelector("#jira-board-search").value="";if(jiraFilterBase!==undefined)updateJiraFilterQuery();renderJiraFieldOptions();refreshJiraBoardFilters()});
const jiraFilterMenu=document.querySelector("#jira-filter-menu");jiraFilterMenu.addEventListener("toggle",()=>{document.querySelector("#jira-filter-toggle").setAttribute("aria-expanded",String(jiraFilterMenu.open));if(jiraFilterMenu.open)renderJiraFieldOptions()});
document.addEventListener("click",event=>{if(jiraFilterMenu.open&&!jiraFilterMenu.contains(event.target))jiraFilterMenu.open=false});
document.addEventListener("keydown",event=>{if(event.key==="Escape"&&jiraFilterMenu.open){jiraFilterMenu.open=false;document.querySelector("#jira-filter-toggle").focus()}});
function editUrlGroup(group){const form=document.querySelector("#url-group-form");urlGroupEditingId=group.id;document.querySelector("#url-group-name").value=group.name;document.querySelector("#url-group-urls").value=group.urls.join(String.fromCharCode(10));form.hidden=false;form.scrollIntoView({block:"nearest"});document.querySelector("#url-group-name").focus()}
function highlightJiraRow(){document.querySelectorAll("#jira-issues [data-issue-key]").forEach(row=>{const selected=row.dataset.issueKey===highlightedJiraIssue?.key;row.classList.toggle("jira-highlighted",selected);row.setAttribute("aria-pressed",String(selected))});if(highlightedJiraIssue&&!document.querySelector('[data-view="jira"]').hidden){const row=[...document.querySelectorAll("#jira-issues [data-issue-key]")].find(item=>item.dataset.issueKey===highlightedJiraIssue.key);row?.scrollIntoView({block:"nearest"});row?.focus({preventScroll:true})}}
function recentJiraStatus(issue){
  if(issue.statusCategory==="done")return "done";
  if(issue.statusCategory==="indeterminate")return "in_progress";
  if(issue.statusCategory==="new")return "todo";
  const status=issue.status.trim().toLowerCase();
  if(/^(done|closed|resolved|complete|completed)$/u.test(status))return "done";
  return /progress|review|development/u.test(status)?"in_progress":"todo";
}
function homeJiraLegend(label,attribute,entries){
  const legend=document.createElement("ul");
  legend.className="home-jira-legend";
  legend.setAttribute("aria-label",label);
  for(const [key,text] of entries){
    const item=document.createElement("li");
    item.dataset[attribute]=key;
    item.textContent=text;
    legend.append(item);
  }
  return legend;
}
// Map local calendar time onto a five-day week. UTC arithmetic on the local
// fields keeps daylight-saving changes from adding or removing work hours.
function sprintWorkClock(timestamp){
  const date=new Date(timestamp);
  const day=86400000;
  const localDay=Date.UTC(date.getFullYear(),date.getMonth(),date.getDate());
  const weeks=Math.floor((localDay-Date.UTC(1970,0,5))/(7*day)); // Monday baseline
  const weekday=(date.getDay()+6)%7;
  const time=((date.getHours()*60+date.getMinutes())*60+date.getSeconds())*1000+date.getMilliseconds();
  return weeks*5*day+Math.min(weekday*day+time,5*day);
}
function renderHomeSprint(sprints){
  if(!sprints.length)return;
  const byEnd=(a,b)=>(Date.parse(a.endDate)||Infinity)-(Date.parse(b.endDate)||Infinity);
  const sprint=[...sprints].sort(byEnd)[0];
  const section=document.createElement("section"),heading=document.createElement("div"),name=document.createElement("strong"),ending=document.createElement("time"),metrics=document.createElement("div");
  section.className="home-sprint";
  heading.className="home-sprint-heading";
  name.textContent=sprint.name;
  const now=Date.now(),start=Date.parse(sprint.startDate),end=Date.parse(sprint.endDate);
  ending.textContent=Number.isFinite(end)?"Ends "+new Date(end).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"}):"End date unavailable";
  heading.append(name,ending);
  metrics.className="home-sprint-metrics";
  const metric=(label,detail,value,max,tone)=>{
    const wrapper=document.createElement("div"),caption=document.createElement("div"),name=document.createElement("strong"),reading=document.createElement("span"),bar=document.createElement("progress");
    wrapper.className="home-sprint-metric";
    caption.className="home-sprint-label";
    name.textContent=label;
    reading.textContent=detail;
    caption.append(name,reading);
    wrapper.append(caption);
    if(Number.isFinite(value)&&max>0){
      bar.max=max;bar.value=Math.max(0,Math.min(value,max));bar.dataset.tone=tone;
      bar.setAttribute("aria-label",label+" · "+detail);
      wrapper.append(bar);
    }
    metrics.append(wrapper);
  };
  const workStart=sprintWorkClock(start),workNow=sprintWorkClock(now),workEnd=sprintWorkClock(end);
  const total=workEnd-workStart,used=workNow-workStart;
  const daysLeft=Math.floor((workEnd-workNow)/86400000);
  const timeLeft=!Number.isFinite(end)?"Unavailable":now>=end?"Ended":workEnd===workNow?"0 work days left":daysLeft===0?"Under 1 work day left":daysLeft===1?"1 work day left":daysLeft+" work days left";
  const elapsed=used/total;
  metric("Sprint time",timeLeft,used,total,elapsed>=.85?"late":elapsed>=.6?"soon":"time");
  const remaining=sprint.total-sprint.done;
  metric(sprint.partial?"Sprint tasks":"Assigned tasks",remaining+" of "+sprint.total+" left",sprint.done,sprint.total,"tasks");
  section.append(heading,metrics);
  return section;
}
function renderRecentJira(issues,message,sprints=[]){
  const home=document.querySelector("#home-jira");home.replaceChildren();
  if(message)homeEmpty(home,message);
  if(!issues.length){if(!message)homeEmpty(home,"No recent assigned Jira issues. Connect or sync Jira from Settings.");return}
  const sprint=renderHomeSprint(sprints);if(sprint)home.append(sprint);
  const recent=issues.slice(0,5).map(issue=>({issue,status:recentJiraStatus(issue)}));
  recent.sort((a,b)=>Number(a.status==="done")-Number(b.status==="done"));
  home.append(homeJiraLegend("Issue status colors","status",[
    ["todo","To do"],["in_progress","In progress"],["done","Done"]
  ]));
  recent.forEach(({issue,status})=>{
    const row=homeRow("task",issue.summary,issue.key+" · "+issue.status+" · Updated "+new Date(issue.updatedAt).toLocaleString(),()=>{
      highlightedJiraIssue=issue;selectPage("jira");if(latestJiraState)renderJira(latestJiraState);vscode.postMessage({type:"navigation.select",page:"jira"})
    },"Show and highlight "+issue.key+" on the Jira board: "+issue.summary+" ("+issue.status+")");
    row.dataset.status=status;
    home.append(row);
  });
}
window.addEventListener("message",event=>{const message=event.data;if(message?.type==="urls.saved"){const form=document.querySelector("#url-group-form");form?.reset();if(form)form.hidden=true;urlGroupEditingId=undefined}else if(message?.type==="jira.state"&&!message.state.connection){highlightedJiraIssue=undefined;jiraBoardSearch="";jiraBoardSelections={};document.querySelector("#jira-board-search").value="";document.querySelector("#jira-filter-count").textContent="";latestJiraState=message.state;document.querySelector("#home-jira").replaceChildren();homeEmpty(document.querySelector("#home-jira"),"Connect Jira from Settings to load recent work.")}});
const savedFilters = document.querySelector("#jira-saved-filters"),
  loadFilters = document.querySelector("#jira-load-filters");
let savedFiltersConnection;
let loadedSavedFilters = [];
loadFilters.addEventListener("click", () => {
  loadFilters.disabled = true;
  document.querySelector("#jira-message").textContent =
    "Loading saved filters…";
  vscode.postMessage({ type: "jira.filters" });
});
savedFilters.addEventListener("change", () => {
  const filter = loadedSavedFilters.find(item => item.id === savedFilters.value);
  if (filter && typeof filter.jql === "string") {
    const query = filter.jql;
    resetJiraFieldSelections();
    jiraQueryInput.value = query;
    jiraQueryDraft = true;
    submitJiraQuery();
  }
});
window.addEventListener("message", (event) => {
  const message = event.data;
  if (message?.type === "jira.filters") {
    loadedSavedFilters = Array.isArray(message.filters) ? message.filters : [];
    loadFilters.disabled = false;
    savedFilters.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Saved filters";
    savedFilters.append(placeholder);
    for (const filter of message.filters || []) {
      const option = document.createElement("option");
      option.value = filter.id;
      option.textContent = filter.name;
      savedFilters.append(option);
    }
    document.querySelector("#jira-message").textContent =
      message.message ||
      (message.filters?.length
        ? ""
        : "No saved filters available. On Data Center, mark filters as favourites in Jira.");
  } else if (message?.type === "jira.state" && savedFiltersConnection !== JSON.stringify([message.state.connection?.id,message.state.connection?.baseUrl,message.state.currentUser?.accountId])) {
    savedFiltersConnection = JSON.stringify([message.state.connection?.id,message.state.connection?.baseUrl,message.state.currentUser?.accountId]);
    savedFilters.replaceChildren();
    loadedSavedFilters = [];
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Saved filters";
    savedFilters.append(placeholder);
  }
});
`;
