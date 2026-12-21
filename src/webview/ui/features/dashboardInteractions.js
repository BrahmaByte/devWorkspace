const fullscreenToggle=iconButton("focus","Toggle full-screen focus mode",()=>vscode.postMessage({type:"shell.fullscreen"}));fullscreenToggle.id="fullscreen-toggle";document.querySelector(".header-tools").append(fullscreenToggle);
const homeEmpty = (container, message) => {
  const empty = document.createElement("p");
  empty.className = "home-empty";
  empty.textContent = message;
  container.append(empty);
};
