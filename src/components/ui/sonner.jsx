import { Toaster as Sonner } from "sonner";
import { useTheme } from "@/lib/ThemeProvider";

export function Toaster(props) {
  const { theme } = useTheme();
  return (
    <Sonner
      theme={theme}
      position="top-center"
      closeButton
      richColors
      duration={3500}
      toastOptions={{
        className: "text-xs font-medium shadow-lg border border-border",
        style: {
          background: "hsl(var(--popover))",
          color: "hsl(var(--popover-foreground))",
          borderColor: "hsl(var(--border))",
        },
      }}
      {...props}
    />
  );
}
