import { asset } from "./assets";
import { defaultJiraBoardJql } from "../../domain/jira/models";

export const dashboardInteractionsStyles = asset(
  "styles/dashboardInteractions.css",
);

export const dashboardInteractionsScript = asset(
  "features/dashboardInteractions.js",
);
export const jiraBoardScript = asset("features/jiraBoard.js").replace(
  "DEFAULT_JIRA_BOARD_JQL",
  () => JSON.stringify(defaultJiraBoardJql),
);
