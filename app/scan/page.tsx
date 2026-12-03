import ScanExperience from "../../components/ScanExperience";

export default function ScanPage({ searchParams }: { searchParams?: { side?: string; pair?: string } }) {
  const side = searchParams?.side === "left" ? "left" : "right";
  const pairId = typeof searchParams?.pair === "string" && searchParams.pair ? searchParams.pair : null;
  return (
    <section className="block scan-page" id="scan">
      <ScanExperience initialSide={side} pairId={pairId} />
    </section>
  );
}
