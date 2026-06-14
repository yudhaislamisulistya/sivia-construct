import { PageHeader } from "../components/ui/PageHeader.jsx";
import { EmptyState } from "../components/ui/States.jsx";
import { Hammer } from "lucide-react";

/** Generic placeholder for routes whose page is not yet built. */
export default function Placeholder({ title = "Coming soon", eyebrow = "Sivia Construct", description }) {
  return (
    <div className="app-content-inner">
      <PageHeader eyebrow={eyebrow} title={title} />
      <div className="panel">
        <EmptyState icon={Hammer} title="Under construction" description={description || "This section is being built."} />
      </div>
    </div>
  );
}
