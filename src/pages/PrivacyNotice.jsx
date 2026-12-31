// src/pages/PrivacyNotice.jsx
import { Link } from "react-router-dom";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { SectionCard } from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";

export default function PrivacyNotice() {
  const { user } = useAuth();

  return (
    <div className="max-w-3xl mx-auto space-y-5 animate-fade-up">
      <div className="flex items-center justify-between">
        <Button asChild variant="ghost" size="sm">
          <Link to={user ? "/dashboard" : "/"}>
            <ArrowLeft className="h-4 w-4" /> Back
          </Link>
        </Button>
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
          <ShieldCheck className="h-4 w-4" /> Privacy Policy
        </span>
      </div>

      <SectionCard
        title="CM Invoice — Privacy Policy"
        description="Effective date: December 2026"
      >
        <div className="space-y-4 text-sm text-muted-foreground leading-relaxed">
          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-foreground">1. Information We Collect</h3>
            <p>
              We store account authentication details (email and profile metadata), vendor billing profiles
              (business name, dealer code, GSTIN, address, and optional stamp image), invoice records,
              and uploaded Delivery Order documents solely to operate billing and reporting features.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-foreground">2. Local On-Device Storage</h3>
            <p>
              To support faster startup and offline sync readiness, CM Invoice may cache session metadata,
              theme preferences, EMI billing day settings, and invoice records in browser storage
              (<code className="font-mono text-xs text-foreground">localStorage</code> /{" "}
              <code className="font-mono text-xs text-foreground">IndexedDB</code>). Local data is scoped per
              signed-in account and cleared when fully synced during sign-out.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-foreground">3. File Uploads &amp; Security</h3>
            <p>
              Uploaded Delivery Orders and vendor stamps are stored in cloud object storage scoped to your
              account. Access control, tenant isolation, and optional 6-digit 2FA PIN protection help prevent
              unauthorized access.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-foreground">4. Data Sharing &amp; Deletion</h3>
            <p>
              We do not sell personal data or share merchant records with advertisers. You may delete vendor
              profiles, invoices, or request full account deletion through your administrator or support contact.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-foreground">5. Contact</h3>
            <p>
              For privacy or data requests, contact the application administrator via{" "}
              <a
                href="mailto:sivp1401@gmail.com"
                className="font-semibold text-primary hover:underline"
              >
                sivp1401@gmail.com
              </a>.
            </p>
          </section>
        </div>
      </SectionCard>
    </div>
  );
}
