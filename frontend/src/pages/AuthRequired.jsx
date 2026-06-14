import { Link, useLocation } from "react-router-dom";
import { Lock, ArrowLeft } from "lucide-react";
import { routes } from "../config/routes.js";
import { ENV } from "../app/environment.js";
import { PageHeader } from "../components/ui/PageHeader.jsx";

export default function AuthRequired() {
  const location = useLocation();
  const from = location.state?.from;
  return (
    <div className="app-content-inner">
      <PageHeader eyebrow="Access" title="Authentication required" icon={Lock} />
      <div className="panel" style={{ maxWidth: 640 }}>
        <div className="panel-body col gap-4">
          <p className="text-sm">
            Modul ini membutuhkan sesi JWT yang valid dan hak akses organisasi. Konfigurasi PostgREST saat ini
            berjalan dalam mode <strong>{ENV.authMode}</strong>.
          </p>
          <div className="col gap-2 text-sm text-muted">
            <p>Aplikasi mendukung tiga mode autentikasi:</p>
            <ul style={{ paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 }}>
              <li><strong className="text-strong">anonymous</strong> — membaca katalog publik (modules, standards, units, system materials).</li>
              <li><strong className="text-strong">jwt</strong> — sesi penuh dengan akses berbasis RLS dan organisasi (membutuhkan penerbit JWT).</li>
              <li><strong className="text-strong">demo</strong> — demonstrasi antarmuka dengan data fixture lokal berlabel <em>Demo Data</em>.</li>
            </ul>
          </div>
          <p className="text-xs text-subtle">
            Penerbit JWT belum dikonfigurasi pada infrastruktur ini. Data proyek hanya dapat diakses
            setelah provider autentikasi tersedia dan token diteruskan sebagai <code className="mono">Authorization: Bearer</code>.
          </p>
          <div className="row gap-2">
            <Link to={from || routes.dashboard} className="btn btn-subtle"><ArrowLeft size={15} /> Go back</Link>
            <Link to={routes.settingsConnection} className="btn">Connection settings</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
