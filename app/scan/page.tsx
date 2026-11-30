import ScanExperience from "../../components/ScanExperience";

export default function ScanPage({ searchParams }: { searchParams?: { side?: string } }) {
  const side = searchParams?.side === "left" ? "left" : "right";
  return (
    <section className="block scan-page" id="scan">
      <ScanExperience initialSide={side} />
    </section>
  );
}
