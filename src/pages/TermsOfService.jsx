// src/pages/TermsOfService.jsx
import { Link } from "react-router-dom";
import { ArrowLeft, FileText } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { SectionCard } from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";

export default function TermsOfService() {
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
          <FileText className="h-4 w-4" /> Terms of Service
        </span>
      </div>

      <SectionCard
        title="CM Invoice — Terms of Service"
        description="Effective date: December 2026"
      >
        <div className="space-y-4 text-sm text-muted-foreground leading-relaxed">
          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-foreground">1. Authorized Use</h3>
            <p>
              CM Invoice is provided to authorized retail dealers and finance partners for invoice generation,
              EMI schedule preparation, incentive simulation, and business analytics. You are responsible for
              verifying extracted Delivery Order fields, GSTINs, HSN codes, and final tax amounts before issuing bills.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-foreground">2. Account Responsibility</h3>
            <p>
              Keep your login credentials and optional 6-digit security PIN confidential. Do not share administrator
              access or customer portal credentials outside authorized personnel.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-foreground">3. Accuracy of Calculations</h3>
            <p>
              Incentive simulations and EMI schedules are planning aids based on configured slab rules and entered
              principal amounts. Final payouts and lender repayment schedules remain governed by your official
              finance partner agreements.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-foreground">4. Governing Law &amp; Jurisdiction</h3>
            <p>
              These terms are governed by the laws of India. Any disputes are subject to the exclusive jurisdiction
              of the competent courts in the merchant&apos;s operating jurisdiction.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-foreground">5. Contact</h3>
            <p>
              Questions about these terms can be sent to{" "}
              <a
                href="mailto:sivp1401@gmail.com"
                className="font-semibold text-primary hover:underline"
              >
                sivp1401@gmail.com
              </a>
              .
            </p>
          </section>
        </div>
      </SectionCard>
    </div>
  );
}
