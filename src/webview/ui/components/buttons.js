function createIcon(name) {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("class", "ui-icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(namespace, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

function createButton({ label, action, icon, text, primary = false }) {
  const control = document.createElement("button");
  control.type = "button";
  control.title = label;
  if (icon) {
    control.classList.add("icon-button");
    control.setAttribute("aria-label", label);
    control.append(createIcon(icon));
  }
  if (primary) control.classList.add("primary-icon-button");
  if (text) control.append(text);
  control.addEventListener("click", action);
  return control;
}

const button = (label, action) => createButton({ label, action, text: label });
const iconButton = (icon, label, action) =>
  createButton({ label, action, icon });
