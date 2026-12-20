const fullscreenToggle=iconButton("focus","Toggle full-screen focus mode",()=>vscode.postMessage({type:"shell.fullscreen"}));fullscreenToggle.id="fullscreen-toggle";document.querySelector(".header-tools").append(fullscreenToggle);
let urlGroupEditingId,highlightedJiraIssue,latestJiraState;
const jiraFilterFields={openSprints:"Open sprints",project:"Project",parentKey:"Parent",assignee:"Assignee",status:"Status",issueType:"Work type",labels:"Labels"};
let jiraBoardSearch="",jiraBoardSelections={},jiraActiveField;
const jiraQueryInput=document.querySelector("#jira-search-query");
let jiraFilterBase,jiraQueryDraft=false,jiraSubmittedQuery;
const jiraDefaultQuery=DEFAULT_JIRA_BOARD_JQL;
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
