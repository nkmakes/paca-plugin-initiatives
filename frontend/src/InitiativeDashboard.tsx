import type { ViewExtensionProps } from "@paca-ai/plugin-sdk-react";
import PortfolioView from "./PortfolioView";

export default function InitiativeDashboard(props: ViewExtensionProps) {
  return <PortfolioView {...props} mode="dashboard" />;
}
