"""Render the built webview offline. Compare captures from the same machine."""
import argparse
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright


def check_inbox(page, html, output):
    page.set_default_timeout(4000)
    page.evaluate("""() => {
      window.requests = [];
      window.acquireVsCodeApi = () => ({
        getState: () => ({}), setState: () => {},
        postMessage: m => window.requests.push(m)
      });
    }""")
    page.set_content(html)
    def send(kind, **fields):
        page.evaluate("data => window.dispatchEvent(new MessageEvent('message',{data}))", dict(type=kind, **fields))
    send("shell.state", page="home", platform="Test")
    pr = dict(id="demo/work#42", repository="demo/work", number=42, title="Improve sidebar navigation",
              author="alex", checkStatus="passing", checks=[], headSha="a"*40, changedFiles=301)
    send("github.pullRequests.state", state=dict(connected=True, reviewRequested=[pr], authored=[], moreReviews=True))
    page.get_by_text("View all on GitHub").click()
    assert page.evaluate("requests.at(-1).tab") == "review"
    send("github.pullRequests.state", state=dict(connected=True, reviewRequested=[], authored=[], message="Refresh failed"))
    assert page.locator(".pr-row").count() == 1
    view = page.locator(".pr-row").get_by_title("View changed files and diff")
    view.click()
    old = page.evaluate("requests.at(-1).requestId")
    view.click()
    current = page.evaluate("requests.at(-1).requestId")
    assert old != current
    send("github.pullRequests.diff", requestId=current, pr=pr,
         files=[dict(filename="sidebar.ts", additions=1, deletions=1, patch="-before\n+after")])
    send("github.pullRequests.diffError", requestId=old, message="Stale error")
    assert page.locator("#home-pr-diff-dialog").is_visible()
    assert "1 of 301" in page.locator("#home-pr-diff-stats").inner_text()
    page.locator("#home-pr-diff-dialog").screenshot(path=str(Path(output) / "inbox-diff.png"))
    page.locator("#home-pr-diff-approve").click()
    assert page.evaluate("requests.at(-1).headSha") == pr["headSha"]
    page.close()


def check_saved_card_layouts(page, html):
    page.evaluate("""() => {
      window.savedLayout = {
        cardLayouts: {"home-card-0": {width:"720px", height:"410px"},
          "workspace-card-7": {width:"700px", height:"365px"}},
        cardOrder: {"home:dashboard-grid":["home-card-2", "home-card-4",
          "home-next-meeting-card", "home-today-card", "home-card-0"]}
      };
      window.acquireVsCodeApi = () => ({
        getState: () => structuredClone(window.savedLayout),
        setState: (state) => window.savedLayout = structuredClone(state),
        postMessage: () => {}
      });
    }""")
    page.set_content(html)
    sticky = page.locator('[data-layout-id="home-sticky-notes"]')
    project = page.locator('[data-layout-id="workspace-projects"]')
    assert sticky.evaluate("el => [el.style.width, el.style.getPropertyValue('--saved-card-height')]") == ["720px", "410px"]
    assert project.evaluate("el => [el.style.width, el.style.height]") == ["700px", "365px"]
    cards = page.locator('[data-layout-group="home"] > .layout-card')
    assert cards.first.get_attribute("data-layout-id") == "home-recent-jira"
    for width in (640, 1366):
        page.set_viewport_size({"width": width, "height": 880})
        assert sticky.evaluate("el => el.getBoundingClientRect().width <= el.parentElement.clientWidth")
        assert "home-sticky-notes" not in page.evaluate("savedLayout.cardLayouts")
    grip = sticky.locator(".layout-drag-handle")
    assert grip.get_attribute("title") == grip.get_attribute("aria-label")
    grip.press("ArrowUp")
    assert page.evaluate("savedLayout.cardOrder.home[3]") == "home-sticky-notes"
    page.set_content(html)
    assert cards.nth(3).get_attribute("data-layout-id") == "home-sticky-notes"
    assert sticky.evaluate("el => el.style.width") == "720px"
    page.close()


def capture(page, output, reference):
    path = Path("artifacts/visual") / output
    path.mkdir(parents=True, exist_ok=True)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(30000)
    page.clock.set_fixed_time(time=datetime(2026, 1, 2, 10, tzinfo=timezone.utc))
    html = subprocess.check_output([
        "node", "-e", """process.stdout.write(require('./dist/src/webview/app/shell')
           .createWebviewHtml('vscode-webview://test', 'data:image/png;base64,' +
             require('node:fs').readFileSync('assets/devdashboardv1-icon.png','base64')))"""
    ]).decode()
    check_inbox(page.context.browser.new_page(offline=True), html, path)
    check_saved_card_layouts(page.context.browser.new_page(offline=True), html)
    page.evaluate("""() => {
      window.requests = [];
      window.acquireVsCodeApi = () => ({
        getState: () => ({}), setState: () => {},
        postMessage: m => window.requests.push(m)
      });
    }""")
    page.set_content(html)
    assert page.evaluate("requests.some(m=>m.type==='shell.ready')"), errors
    changed = []
    for theme in ("light", "dark"):
        if page.locator("html").get_attribute("data-theme") != theme:
            page.locator("#theme-toggle").click()
        assert page.locator("html").get_attribute("data-theme") == theme
        for view in "home jira calendar workspace notes knowledge settings search".split():
            page.evaluate("""page => window.dispatchEvent(new MessageEvent('message',
              {data:{type:'shell.state',page,platform:'Test'}}))""", view)
            page.locator(f'[data-view="{view}"]').wait_for(state="visible")
            if view == "calendar":
                page.evaluate("""() => window.dispatchEvent(new MessageEvent('message',
                  {data:{type:'calendar.state',state:{year:2026, entries:[], leaveTypes:[],
                    sources:[], nextWorkday:{date:'2026-01-05',items:['Leave · Annual']}}}}))""")
                assert "Annual" in page.locator("#calendar-next-workday").inner_text()
            if view == "settings":
                assert page.locator(".settings-category").evaluate_all(
                    "items=>items.map(item=>item.dataset.tone)"
                ) == ["connections", "development", "network"]
                for provider in ("jira", "confluence", "github"):
                    help_box = page.locator(f"#{provider}-credential-help")
                    summary = help_box.locator("summary")
                    summary.click()
                    assert help_box.evaluate("el => el.open")
                    summary.click()
                # Compare real controls including hidden pages, in both themes.
                assert page.evaluate("""() => {
                  const buttons = [...document.querySelectorAll(
                    '.primary-icon-button,#calendar-save,#calendar-type-save'
                  )];
                  const expected = getComputedStyle(document.querySelector('.json-add'));
                  return buttons.length > 6 && expected.backgroundImage.includes('linear-gradient')
                    && buttons.every(b => getComputedStyle(b).backgroundImage === expected.backgroundImage);
                }"""), "Inconsistent button gradients"
                assert page.evaluate("""() => {
                  const card = document.querySelector('#json-calendar-card');
                  const controls = card.querySelector('.json-calendar-controls');
                  const before = card.style.width;
                  try {
                    return [290,320,420,480,760].every(width => {
                      card.style.width = width + 'px';
                      return controls.clientWidth && controls.scrollWidth <= controls.clientWidth;
                    });
                  } finally { card.style.width = before; }
                }"""), "Calendar controls overflow"
            name = f"{theme}-{view}.png"
            page.screenshot(path=path / name, animations="disabled", caret="hide")
            if view == "settings":
                page.locator(".json-calendar-controls select").select_option("holidays")
                page.locator(".json-add").click()
                request = page.evaluate("requests.at(-1)")
                assert request["type"] == "calendar.json.add" and request["holidays"]
                page.locator(".json-calendar-controls select").select_option("events")
                for label, message in [
                    ("Configure extension-only proxy", "network.configure"),
                    ("Add an IDE", "ide.configure"),
                ]:
                    page.get_by_role("button", name=label, exact=True).click()
                    assert page.evaluate("requests.at(-1).type") == message
    assert page.evaluate("requests.filter(m=>m.type==='github.status').length") == 1
    page.evaluate("""() => {
      const send = data => window.dispatchEvent(new MessageEvent("message",{data}));
      send({type:"ide.state",ides:[{id:"vscode",name:"VS Code"},{id:"test",name:"Test editor"}]});
      send({type:"integration.error",provider:"jira",message:"Check Jira token"});
      send({type:"confluence.state",state:{message:"Wiki unavailable",pages:[]}});
    }""")
    assert page.locator("#jira-settings-message").text_content() == "Check Jira token"
    assert page.locator("#confluence-settings-message").text_content() == "Wiki unavailable"
    assert page.locator(".ide-settings-list button").count() == 1
    assert page.locator(".ide-settings-list button").get_attribute("aria-label") == "Remove Test editor"
    # Use synthetic data to exercise dynamic controls before opening the gallery.
    page.evaluate("""() => {
      const send = data => window.dispatchEvent(new MessageEvent("message",{data}));
      send({type:"shell.state", page:"home", platform:"Test"});
      send({type:"home.state", state:{
        stickyNotes:[], urlGroups:[], developerApplications:[], todaySchedule:[],
        recentJiraIssues:[{key:"DEMO-1",summary:"Review changes",status:"In Progress",
          updatedAt:"2026-01-02T09:30:00Z"}],
        recentJiraSprints:[{name:"Demo sprint",startDate:"2025-12-29T09:00:00Z",
          endDate:"2026-01-09T17:00:00Z",total:8,done:3}],
        meetings:[{id:"test",title:"Design review",startDate:"2026-01-02",
          timeLabel:"10:30 – 11:35 · 1hr 5 min",organizer:"Test team",canJoin:true}]
      }});
    }""")
    assert page.locator(".home-sprint-heading time").inner_text() == "Ends Jan 9, 2026, 5:00 PM"
    assert page.locator("#home-jira progress").count() == 2
    page.emulate_media(reduced_motion="no-preference")
    bar = page.locator("#home-jira progress").first
    assert bar.evaluate("el => getComputedStyle(el).animationName") == "sprint-progress-pulse"
    page.emulate_media(reduced_motion="reduce")
    assert bar.evaluate("el => getComputedStyle(el).animationName") == "none"
    page.emulate_media(reduced_motion=None)
    assert "Design review" in page.locator("#home-next-meeting").inner_text()
    page.screenshot(path=path / "populated-home.png", animations="disabled")
    page.locator(".meeting-action").first.click()
    assert page.evaluate("requests.at(-1).type") == "calendar.json.open"
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"home.state",state:{
        stickyNotes:[], urlGroups:[{id:"docs",name:"Docs",urls:["https://example.test"]}],
        developerApplications:[{id:"editor",name:"Editor",status:"stopped"}],
        meetings:[],todaySchedule:[],recentJiraIssues:[]
      }}
    }))""")
    page.locator(".url-group-name").click()
    assert page.evaluate("requests.at(-1)") == {"type": "urls.openAll", "id": "docs"}
    page.get_by_role("button", name="Edit Docs", exact=True).click()
    group_name = page.locator("#url-group-name")
    group_name.fill("Updated docs")
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"home.meetings",state:{meetings:[],todaySchedule:[]}}
    }))""")
    assert group_name.input_value() == "Updated docs"
    page.get_by_role("button", name="Save URL group", exact=True).click()
    assert page.evaluate("requests.at(-1)") == {
        "type":"urls.update","id":"docs","name":"Updated docs","urls":["https://example.test"]
    }
    assert group_name.is_visible()
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"urls.saved"}
    }))""")
    assert not group_name.is_visible()
    page.get_by_role("button", name="Launch Editor", exact=True).click()
    assert page.evaluate("requests.at(-1)") == {"type": "apps.launch", "id": "editor"}
    # Changing the workspace invalidates results from a previous fetch.
    page.evaluate("""() => {
      const send = data => window.dispatchEvent(new MessageEvent("message", {data}));
      send({type:"shell.state",page:"workspace",platform:"Test"});
      send({type:"workspace.state",revision:2,checkUpstream:true,
        projects:[{id:"demo",name:"Example",localPath:"/example",gitBranch:"main"}],
        commands:[],environmentProfiles:[]});
      send({type:"workspace.upstream",revision:1,id:"demo",status:7});
    }""")
    upstream = page.locator("#project-list .upstream")
    assert "Checking" in upstream.inner_text()
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
        data:{type:"workspace.upstream",revision:2,id:"demo",status:2}
    }))""")
    assert "2 incoming commits" in upstream.inner_text()
    page.get_by_role("button", name="Edit project", exact=True).click()
    assert page.locator("#project-path").input_value() == "/example"
    page.locator("#project-name").fill("Renamed")
    page.evaluate("""() => {
      const send = data => window.dispatchEvent(new MessageEvent("message", {data}));
      send({type:"projects.pathSelected",name:"Suggested",localPath:"/selected"});
      send({type:"commands.pathSelected",localPath:"/terminal"});
      send({type:"commands.pathSelected",localPath:42});
      send({type:"workspace.state",projects:[],commands:[]});
    }""")
    assert page.locator("#project-name").input_value() == "Renamed"
    assert page.locator("#project-name").evaluate("el => el === document.activeElement")
    assert page.locator("#command-directory").input_value() == "/terminal"
    assert "2 incoming commits" in upstream.inner_text()
    page.locator("#project-form button[type=submit]").click()
    assert page.evaluate("requests.at(-1)") == {
        "type":"projects.update", "id":"demo", "name":"Renamed", "localPath":"/selected"
    }
    page.locator("#project-fetch").click()
    assert page.evaluate("requests.at(-1).type") == "workspace.refresh"
    environment = page.locator("#environment-query")
    environment.fill("DEMO")
    environment.press("Enter")
    assert page.evaluate("requests.at(-1)") == {"type":"environment.search","query":"DEMO"}
    page.evaluate("""() => {
      const send = (query,names) => window.dispatchEvent(new MessageEvent("message", {
        data:{type:"environment.results",query,names}
      }));
      send("DEMO",["DEMO_KEY","invalid name"]);
      send("OLD",["OLD_KEY"]);
    }""")
    variables = page.locator("#user-environment-results")
    assert variables.locator("strong").all_text_contents() == ["DEMO_KEY"]
    assert "Value hidden" in variables.inner_text()
    # No live access or clone is performed by the message collector.
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"github.state",state:{connected:true,login:"demo",owner:"demo",
        organizations:[],hasMore:true,repositories:[{
          id:"repo",owner:"demo",name:"example",description:"A repository"
        }]}}
    }))""")
    search = page.get_by_role("textbox", name="Search loaded repositories")
    search.fill("no matches")
    assert page.locator(".github-row").count() == 0
    search.fill("example")
    clone = page.get_by_role("button", name="Clone demo/example and add to Project launcher")
    clone.click()
    assert page.evaluate("requests.at(-1)") == {"type":"github.clone", "id":"repo"}
    assert clone.is_disabled()
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"github.state",statusOnly:true,state:{connected:false,repositories:[],organizations:[]}}
    }))""")
    assert clone.is_disabled()
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"github.state",state:{}}
    }))""")
    assert clone.is_enabled()
    assert "could not be displayed" in page.locator(".github-message").inner_text()
    # Refresh must not replace a draft while a save is in flight.
    page.evaluate("""() => {
      const send = data => window.dispatchEvent(new MessageEvent("message",{data}));
      send({type:"shell.state",page:"notes",platform:"Test"});
      send({type:"notes.state",stickyNotes:[],notes:[{
        id:"n",title:"<b>Literal</b>",content:"Original",updatedAt:"2026-01-01T12:00:00Z"
      }]});
    }""")
    assert page.locator(".note-row-title").inner_text() == "<b>Literal</b>"
    # Two drafts can be created before either host acknowledgement arrives.
    def save_draft(title, content):
        # Complete this input burst in one browser task so the debounce timer
        # cannot fire between keystrokes on a busy test machine.
        request = page.evaluate("""([title,content]) => {
          document.querySelector("#note-new").click();
          for (const [id,value] of [["note-title",title],["note-content",content]]) {
            const field = document.getElementById(id);
            field.value = value;
            field.dispatchEvent(new Event("input",{bubbles:true}));
          }
          document.querySelector("#note-form").requestSubmit();
          return requests.at(-1);
        }""", [title,content])
        assert request["type"] == "notes.create" and request["title"] == title
        return request["requestId"]

    first = save_draft("First", "Alpha")
    second = save_draft("Second", "Beta")
    assert first != second
    def acknowledge(request_id, note_id):
        page.evaluate("""([requestId,id]) => window.dispatchEvent(new MessageEvent("message", {
          data:{type:"notes.created",requestId,id,updatedAt:"2026-01-02T10:00:00Z"}
        }))""", [request_id, note_id])

    acknowledge(first, "first")
    assert page.locator("#note-id").input_value() == ""
    assert page.locator("#note-content").input_value() == "Beta"
    acknowledge(second, "second")
    acknowledge(first, "first")
    page.locator("#note-content").fill("Beta edited")
    page.locator("#note-form").evaluate("form => form.requestSubmit()")
    assert page.evaluate("requests.at(-1)") == {
        "type":"notes.update","id":"second","expected":"2026-01-02T10:00:00Z",
        "title":"Second","content":"Beta edited"
    }
    assert not page.evaluate("requests.some(m=>m.type==='notes.update' && m.id==='first')")
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"notes.saved",originalId:"second",id:"second",updatedAt:"2026-01-02T10:00:01Z"}
    }))""")
    page.locator(".note-row").first.click()
    page.locator("#note-content").fill("My draft")
    # Playwright wait_for_function uses eval, which the webview CSP forbids.
    for _ in range(60):
        edit = page.evaluate("requests.at(-1)")
        if edit["type"] == "notes.update" and edit["id"] == "n":
            break
        page.wait_for_timeout(100)
    assert edit["type"] == "notes.update" and edit["id"] == "n"
    assert edit["expected"] == "2026-01-01T12:00:00Z" and edit["content"] == "My draft"
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"notes.state",notes:[],stickyNotes:[]}
    }))""")
    assert page.locator("#note-content").input_value() == "My draft"
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"shell.state",page:"home",platform:"Test"}
    }))""")
    # A bookmark arrives before its note, and search can later select another note.
    page.evaluate("""() => {
      const send = data => window.dispatchEvent(new MessageEvent("message",{data}));
      send({type:"notes.saved",originalId:"n",id:"n",updatedAt:"2026-01-02T09:00:00Z"});
      send({type:"confluence.bookmarked",noteId:"book"});
      send({type:"notes.state",stickyNotes:[],notes:[],query:"obsolete"});
      send({type:"notes.state",stickyNotes:[],notes:[
        {id:"n",title:"Draft",content:"My draft",updatedAt:"2026-01-02T09:00:00Z"},
        {id:"book",title:"Handbook",content:"Bookmark",updatedAt:"2026-01-02T09:01:00Z"}
      ]});
    }""")
    assert page.locator("#note-title").input_value() == "Handbook"
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"search.note",id:"n"}
    }))""")
    assert page.locator("#note-content").input_value() == "My draft"
    # A Notes payload can arrive before its corresponding bookmark confirmation.
    page.evaluate("""() => {
      const send = data => window.dispatchEvent(new MessageEvent("message",{data}));
      send({type:"notes.state",stickyNotes:[],notes:[
        {id:"reverse",title:"Later confirmation",updatedAt:"2026-01-02T10:00:00Z",
          content:"CONFLUENCE REFERENCE BOOKMARK\\nDocument ID: 42\\nURL: https://wiki.test/pages/42"}
      ]});
      send({type:"confluence.bookmarked",noteId:"reverse"});
      send({type:"shell.state",page:"notes",platform:"Test"});
    }""")
    assert page.locator("#note-title").input_value() == "Later confirmation"
    page.get_by_role("button", name="Open Confluence page in focus reader").click()
    assert page.evaluate("requests.at(-1)") == {
        "type": "confluence.reader", "id": "42", "noteId": "reverse"
    }
    page.locator("#reader-close").click()
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message",{
      data:{type:"shell.state",page:"home",platform:"Test"}
    }))""")
    page.locator("#sticky-new").click()
    assert page.locator("#sticky-dialog").is_visible()
    page.locator("#sticky-close").click()
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
        data:{type:"shell.state", page:"calendar", platform:"Test"}
    }))""")
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"calendar.sources",sources:[
        {id:"file",format:"json",name:"Office days",holidays:true,color:"#3378e6"},
        {id:"other",format:"ics",name:"Remote"}
      ]}
    }))""")
    assert page.locator(".json-source-row strong").all_text_contents() == ["Office days"]
    assert "Yearly holidays" in page.locator(".json-source-row small").text_content()
    assert page.locator('[data-view="calendar"]').is_visible()
    for view in ("year", "month", "day", "week"):
        control = page.locator(f'[data-calendar-view="{view}"]')
        control.click()
        assert control.get_attribute("aria-pressed") == "true"
    page.locator("#calendar-add").click()
    assert page.locator("#calendar-entry-dialog").is_visible()
    title = page.locator('#calendar-form [name="title"]')
    title.fill("Keep this plan")
    page.locator("#calendar-save").click()
    save = page.evaluate("requests.at(-1)")
    assert save["type"] == "calendar.save" and len(save["requestId"]) == 32
    def fail_request(request):
        page.evaluate("""request => window.dispatchEvent(new MessageEvent("message", {
          data:{type:"protocol.error",code:"operation_failed",message:"Request failed",
            correlation:request && {requestType:request.type,requestId:request.requestId}}
        }))""",request)
    fail_request(None)
    assert title.is_disabled()
    fail_request({**save,"requestId":"0"*32})
    assert title.is_disabled()
    fail_request(save)
    assert title.is_enabled() and title.input_value() == "Keep this plan"
    page.locator("#calendar-cancel").click()
    assert not page.locator("#calendar-entry-dialog").is_visible()
    page.evaluate("""() => {
      const send = data => window.dispatchEvent(new MessageEvent("message",{data}));
      send({type:"shell.state",page:"jira",platform:"Test"});
      send({type:"jira.state",state:{connection:{id:"team",displayName:"Demo",
        baseUrl:"https://example.test"},issues:[{key:"DEMO-1",summary:"First",status:"Open"},
        {key:"DEMO-2",summary:"Second",status:"Done"}],localCards:[],filter:"",hasMore:true}});
    }""")
    # Open a recent issue outside the active board filter and retain its highlight.
    page.evaluate("""() => {
      const send = data => window.dispatchEvent(new MessageEvent("message",{data}));
      send({type:"home.state",state:{stickyNotes:[],urlGroups:[],developerApplications:[],
        recentJiraIssues:[{key:"DEMO-9",summary:"Outside filter",status:"Open",
          updatedAt:"2026-01-02T09:00:00Z"}]}});
      send({type:"shell.state",page:"home",platform:"Test"});
    }""")
    page.get_by_role("button", name="Show and highlight DEMO-9", exact=False).click()
    assert page.evaluate("requests.at(-1)") == {"type":"navigation.select", "page":"jira"}
    assert page.locator(".jira-highlighted .jira-issue-key").inner_text() == "DEMO-9"
    page.evaluate("""() => {
      const send = data => window.dispatchEvent(new MessageEvent("message",{data}));
      send({type:"jira.state",state:{issues:[],localCards:[]}});
      send({type:"home.state",state:{stickyNotes:[],urlGroups:[],developerApplications:[],
        recentJiraIssues:[{key:"DEMO-9",summary:"Stale",status:"Open",
          updatedAt:"2026-01-02T09:00:00Z"}]}});
      send({type:"jira.state",state:{connection:{id:"team",baseUrl:"https://example.test"},
        issues:[{key:"DEMO-1",summary:"First",status:"Open"},
        {key:"DEMO-2",summary:"Second",status:"Done"}],localCards:[],filter:"",hasMore:true}});
    }""")
    assert "Connect Jira" in page.locator("#home-jira").text_content()
    assert page.locator(".jira-highlighted").count() == 0
    page.locator("#jira-sync").click()
    sync_request = page.evaluate("requests.at(-1)")
    assert sync_request["type"] == "jira.refresh" and len(sync_request["requestId"]) == 32
    assert page.locator("#jira-sync").is_disabled()
    board_search = page.locator("#jira-board-search")
    board_search.fill("Second")
    assert page.locator(".jira-issue-key").all_text_contents() == ["DEMO-2"]
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"jira.local.state",state:{localCards:[]}}
    }))""")
    assert page.locator("#jira-sync").is_disabled()
    assert page.locator(".jira-issue-key").all_text_contents() == ["DEMO-2"]
    board_search.fill("")
    assert page.locator(".jira-issue-key").count() == 2
    more = page.locator("#jira-more")
    more.click()
    more_request = page.evaluate("requests.at(-1)")
    assert more_request["type"] == "jira.more" and len(more_request["requestId"]) == 32
    fail_request(None)
    assert more.is_disabled() and page.locator("#jira-sync").is_disabled()
    fail_request(more_request)
    assert more.is_enabled() and page.locator("#jira-sync").is_disabled()
    more.click()
    fail_request(more_request)
    assert more.is_disabled()
    fail_request(sync_request)
    assert page.locator("#jira-sync").is_enabled()
    assert page.locator("#jira-message").inner_text() == "Request failed"
    assert more.is_disabled()
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"jira.state",state:{connection:{id:"team",baseUrl:"https://example.test"},
        issues:[],localCards:[],filter:"",hasMore:true,resultLimitReached:true}}
    }))""")
    assert more.is_hidden() and page.locator("#jira-sync").is_enabled()
    assert "Board limit reached" in page.locator("#jira-page-status").inner_text()
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"jira.issue",issue:{key:"DEMO-2",summary:"Late closed issue"}}
    }))""")
    assert not page.locator("#jira-reader").is_visible()
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"jira.state",state:{connection:{id:"team",baseUrl:"https://example.test"},
        issues:[{key:"DEMO-1",summary:"First",status:"Open"}],localCards:[],filter:""}}
    }))""")
    page.locator(".jira-issue-key").get_by_text("DEMO-1", exact=True).click()
    page.evaluate("""() => {
      const send = data => window.dispatchEvent(new MessageEvent("message",{data}));
      send({type:"jira.issue",issue:{key:"DEMO-1",summary:"Current issue",
        status:"Open",descriptionHtml:"<p>Rich description</p>"}});
      send({type:"jira.issue",issue:{key:"DEMO-2",summary:"Obsolete issue"}});
      send({type:"jira.comments",issueKey:"DEMO-1",startAt:0,page:{comments:[{
        id:"c1",author:"Demo",createdAt:"2026-01-01T00:00:00Z",html:"<p>First reply</p>"
      }]}});
      send({type:"jira.comments",issueKey:"DEMO-2",startAt:0,page:{comments:[]}});
    }""")
    assert page.locator("#jira-detail h3").inner_text() == "Current issue"
    assert "Rich description" in page.locator("#jira-detail").inner_text()
    assert "First reply" in page.locator("#jira-comments").inner_text()
    comment = page.locator("#jira-comment-body")
    comment.fill("Draft comment")
    page.locator("#jira-comment-submit").click()
    assert page.evaluate("requests.at(-1)") == {
        "type":"jira.comment.add","issueKey":"DEMO-1","body":"Draft comment"
    }
    assert comment.is_disabled()
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
        data:{type:"jira.comment.result",issueKey:"DEMO-1",message:"Cancelled"}
    }))""")
    assert comment.is_enabled() and comment.input_value() == "Draft comment"
    page.locator("#jira-reader-back").click()
    assert not page.locator("#jira-reader").is_visible()
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"shell.state",page:"knowledge",platform:"Test"}
    }))""")
    query = page.locator("#confluence-query")
    query.fill("handbook")
    query.press("Enter")
    assert page.evaluate("requests.at(-1)") == {"type":"confluence.search","query":"handbook"}
    page.evaluate("""() => {
      const deliver = (query,title) => window.dispatchEvent(new MessageEvent("message", {
        data:{type:"confluence.state",state:{query,pages:[{id:"42",title,spaceName:"Docs"}],
          connection:{baseUrl:"https://example.test"},status:"connected"}}
      }));
      deliver("handbook","Handbook");
      deliver("old","Stale result");
    }""")
    assert page.locator(".knowledge-page-row strong").all_text_contents() == ["Handbook"]
    page.locator(".knowledge-page-row").click()
    assert page.evaluate("requests.at(-1)") == {"type":"confluence.preview","id":"42"}
    page.evaluate("""() => {
      const preview = (id,html) => window.dispatchEvent(new MessageEvent("message", {
        data:{type:"confluence.preview",document:{page:{id,title:"Handbook",
          updatedAt:"2026-01-02T09:00:00Z"},html,headings:[]}}
      }));
      preview("42","<p>Current handbook</p>");
      preview("41","<p>Stale handbook</p>");
    }""")
    assert page.locator(".knowledge-article").inner_text().strip() == "Current handbook"
    assert page.locator(".knowledge-detail-header h2").inner_text() == "Handbook"
    assert page.locator("#confluence-detail .wiki-metadata").is_visible()
    actions = page.get_by_role("group", name="Confluence page actions")
    assert actions.get_by_role("button").count() == 4
    actions.get_by_role("button", name="Download Handbook").click()
    assert page.evaluate("requests.at(-1)") == {"type": "confluence.export", "id": "42"}
    page.get_by_role("button",name="Open Handbook in Focus Reader").click()
    assert page.locator("#reader-article").inner_text().strip() == "Current handbook"
    page.locator("#reader-browser").click()
    assert page.evaluate("requests.at(-1)") == {"type":"confluence.open","id":"42"}
    page.locator("#reader-close").click()
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"confluence.reader",document:{page:{id:"42",title:"Late"},html:"Late",headings:[]}}
    }))""")
    assert not page.locator("#confluence-reader").is_visible()
    assert page.locator("#reader-title").text_content() == "Handbook"
    page.locator('.header-tools [data-page="search"]').click()
    assert page.evaluate("requests.at(-1)") == {"type":"navigation.select","page":"search"}
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"shell.state",page:"search",platform:"Test"}
    }))""")
    search = page.locator("#global-search-query")
    assert search.evaluate("el => el === document.activeElement")
    # Repeated acknowledgements must preserve the return page and current focus.
    page.locator("#global-search-back").focus()
    page.evaluate("""() => {
      for (const page of ["search","invalid"]) {
        window.dispatchEvent(new MessageEvent("message", {
          data:{type:"shell.state",page,platform:"Test"}
        }));
      }
    }""")
    assert page.locator("#global-search-back").evaluate("el => el === document.activeElement")
    search.fill("demo")
    search.press("Enter")
    assert page.evaluate("requests.at(-1)") == {"type":"search.query","query":"demo"}
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"search.state",state:{query:"demo",unavailableProviders:["Jira"],
        results:[{type:"note",title:"<b>Demo</b>",detail:"Sample",id:"demo"}]}}
    }))""")
    assert "Jira" in page.locator("#search-provider-status").inner_text()
    results = page.locator("#global-search-results")
    assert "<b>Demo</b>" in results.inner_text()
    results.get_by_role("button",name="Open <b>Demo</b>").click()
    assert page.evaluate("requests.at(-1)") == {"type":"search.open","resultType":"note","id":"demo"}
    page.keyboard.press("Escape")
    assert page.locator('[data-view="knowledge"]').is_visible()
    assert page.evaluate("requests.at(-1)") == {"type":"navigation.select","page":"knowledge"}
    assert page.locator('.header-tools [data-page="search"]').evaluate(
        "el => el === document.activeElement")
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"shell.state",page:"search",platform:"Test"}
    }))""")
    page.locator("#global-search-back").click()
    assert page.locator('[data-view="knowledge"]').is_visible()
    replay = page.locator("#walkthrough-replay")
    replay.click()
    assert page.evaluate("requests.at(-1)") == {"type":"walkthrough.open"}
    page.evaluate("""() => window.dispatchEvent(new MessageEvent("message", {
      data:{type:"walkthrough.state",mode:"tour",version:"test"}
    }))""")
    guide = page.locator(".walkthrough")
    assert guide.is_visible()
    guide.get_by_role("button", name="Next").click()
    assert page.locator('[data-view="settings"]').is_visible()
    guide.get_by_role("button", name="Previous guide step").click()
    assert page.locator('[data-view="home"]').is_visible()
    guide.get_by_role("button", name="Skip").click()
    assert not guide.is_visible()
    assert page.locator('[data-view="knowledge"]').is_visible()
    assert replay.evaluate("el => el === document.activeElement")
    # Render the same components that shipped, without adding a production route.
    page.evaluate("""() => {
      const gallery = document.createElement("section");
      gallery.style.cssText="display:grid;gap:24px;padding:32px;justify-items:start";
      const title=document.createElement("h1");
      title.textContent="Work Deck controls";
      gallery.append(title);
      for(const selector of ["#theme-toggle",".json-add","#calendar-add",".json-calendar-controls","#github-credential-help"]) {
        const copy=document.querySelector(selector).cloneNode(true);

        if(copy.tagName==="DETAILS")copy.open=true;
        gallery.append(copy);
      }
      const disabled=gallery.querySelector(".json-add").cloneNode(true);
      disabled.disabled=true;
      gallery.append(disabled);
      document.querySelector(".app").remove();
      document.body.append(gallery);
    }""")
    for theme in ("light", "dark"):
        page.evaluate("theme=>document.documentElement.dataset.theme=theme", theme)
        primary = page.locator("body > section .json-add").first
        page.mouse.move(0, 0)
        normal = primary.evaluate("el=>getComputedStyle(el).backgroundImage")
        primary.hover()
        assert primary.evaluate("el=>getComputedStyle(el).backgroundImage") != normal
        page.locator("body > section").last.screenshot(
            path=path / f"gallery-{theme}.png", animations="disabled")
    if reference:
        for current in sorted(path.glob("*.png")):
            if current.name.startswith("diff-"):
                continue
            baseline = path.parent / reference / current.name
            old = Image.open(baseline).convert("RGB")
            new = Image.open(current).convert("RGB")
            assert old.size == new.size, current.name
            diff = ImageChops.difference(old, new)
            if diff.getbbox():
                changed.append(current.name)
                diff.save(path / ("diff-" + current.name))
    assert not errors, errors
    print(f"16 views, populated Home and two galleries captured in {path}. Changed images: {changed}")
    if changed:
        raise SystemExit(1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output")
    parser.add_argument("--compare")
    args = parser.parse_args()
    if args.output == args.compare:
        parser.error("Use different capture and reference directories")
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
        capture(browser.new_page(viewport={"width": 1366, "height": 880},
                                 locale="en-US", timezone_id="UTC", offline=True),
                args.output, args.compare)
        browser.close()
