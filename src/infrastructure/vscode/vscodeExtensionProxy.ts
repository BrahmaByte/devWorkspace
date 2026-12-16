import * as vscode from "vscode";
import {
  validateProxyUrl,
  validateProxyCa,
  type ExtensionProxyConfig,
} from "../http/extensionProxy";

const KEY = "network.customProxy";

export class VscodeExtensionProxy {
  public constructor(private readonly secrets: vscode.SecretStorage) {}
  public async load(): Promise<ExtensionProxyConfig | undefined> {
    const value = await this.secrets.get(KEY);
    return value ? (JSON.parse(value) as ExtensionProxyConfig) : undefined;
  }
  public async configure(): Promise<boolean> {
    const previous = await this.load();
    const mode = await vscode.window.showQuickPick(
      [
        {
          label: "Use VS Code proxy (default)",
          description: "Recommended for corporate networks on Mac and Windows",
          detail:
            "Use VS Code's native proxy discovery, PAC/bypass rules and supported authentication negotiation. No extension-only credentials are required.",
        },
        {
          label: "Configure extension-only proxy",
          description: "Fixed HTTP/HTTPS proxy: Basic or no authentication",
          detail:
            "Does not negotiate NTLM, Kerberos, Digest or corporate SSO. Use VS Code-managed mode for those environments.",
        },
      ],
      {
        title:
          "Work Deck proxy: " +
          (previous ? "extension-only" : "VS Code default"),
      },
    );
    if (!mode) return false;
    if (mode.label.startsWith("Use")) {
      if (previous) await this.secrets.delete(KEY);
      const action = await vscode.window.showInformationMessage(
        "Work Deck now delegates proxy discovery and authentication negotiation to VS Code. Available authentication depends on your VS Code version, OS and corporate policy. No global settings were changed.",
        "Open VS Code proxy settings",
      );
      if (action)
        await vscode.commands.executeCommand(
          "workbench.action.openSettings",
          "http.proxy",
        );
      return previous !== undefined;
    }
    const url = await vscode.window.showInputBox({
      title: "Extension-only proxy URL",
      prompt:
        "HTTP or HTTPS proxy. HTTPS also encrypts proxy credentials. Applies only to Jira, Confluence and GitHub; no direct fallback.",
      value: previous?.url,
      ignoreFocusOut: true,
      validateInput: (value) => {
        try {
          validateProxyUrl(value);
          return undefined;
        } catch {
          return "Use http://host:port or https://host:port without embedded credentials.";
        }
      },
    });
    if (url === undefined) return false;
    const username = await vscode.window.showInputBox({
      title: "Proxy username (optional)",
      prompt:
        "Enter your IT-provided proxy username for Basic authentication, not your Jira, Confluence or GitHub credentials. Leave empty if authentication is not required.",
      ignoreFocusOut: true,
      validateInput: (value) =>
        /[:\r\n\0]/u.test(value)
          ? "Username cannot contain colon or control characters."
          : undefined,
    });
    if (username === undefined) return false;
    const password = username
      ? await vscode.window.showInputBox({
          title: "Proxy password",
          prompt:
            "Enter the password for your proxy account. Input is hidden; proxy credentials are saved securely in VS Code SecretStorage.",
          password: true,
          ignoreFocusOut: true,
        })
      : undefined;
    if (username && password === undefined) return false;
    const certificate = await vscode.window.showQuickPick(
      ["Use default trusted certificates", "Select corporate CA bundle (PEM)"],
      { title: "Proxy and server TLS trust (verification always enabled)" },
    );
    if (!certificate) return false;
    let ca: string | undefined;
    if (certificate.startsWith("Select")) {
      const files = await vscode.window.showOpenDialog({
        canSelectMany: false,
        canSelectFolders: false,
        filters: { "PEM certificates": ["pem", "crt", "cer"] },
        title: "Select your IT-approved corporate CA bundle",
      });
      if (!files?.[0]) return false;
      if ((await vscode.workspace.fs.stat(files[0])).size > 1_000_000)
        throw new Error("CA bundle is too large.");
      ca = Buffer.from(await vscode.workspace.fs.readFile(files[0])).toString(
        "utf8",
      );
      validateProxyCa(ca);
    }
    const config = {
      url: validateProxyUrl(url),
      ...(username ? { username, password } : {}),
      ...(ca ? { ca } : {}),
    };
    if (
      previous?.url === config.url &&
      previous.username === config.username &&
      previous.password === config.password &&
      previous.ca === config.ca
    )
      return false;
    await this.secrets.store(KEY, JSON.stringify(config));
    void vscode.window.showInformationMessage(
      "Extension-only proxy saved. Sync Jira, refresh Confluence or reconnect GitHub to retry; no reload needed.",
    );
    return true;
  }
}
