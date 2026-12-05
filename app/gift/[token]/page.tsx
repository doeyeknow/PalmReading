import GiftClient from "./GiftClient";
import { PAGES_PLACEHOLDER_SEGMENT } from "../../../lib/palm/pathSegment";

export function generateStaticParams() {
  return [{ token: PAGES_PLACEHOLDER_SEGMENT }];
}

export default function GiftPage() {
  return <GiftClient />;
}
