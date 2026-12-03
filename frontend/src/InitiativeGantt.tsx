import type { ViewExtensionProps } from "@paca-ai/plugin-sdk-react";
import PortfolioView from "./PortfolioView";

export default function InitiativeGantt(props: ViewExtensionProps) {
  return <PortfolioView {...props} mode="gantt" />;
}
