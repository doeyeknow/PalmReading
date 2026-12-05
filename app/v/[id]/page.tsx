import VideoShareClient from "./VideoShareClient";
import { PAGES_PLACEHOLDER_SEGMENT } from "../../../lib/palm/pathSegment";

export function generateStaticParams() {
  return [{ id: PAGES_PLACEHOLDER_SEGMENT }];
}

export default function VideoSharePage() {
  return <VideoShareClient />;
}
