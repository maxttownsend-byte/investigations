import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { motion } from "motion/react";
import { Toaster } from "@/components/ui/sonner";
import { AccessGate } from "@/components/access-gate";
import { cn } from "@/lib/utils";
import logo from "@/assets/company-logo.svg";

const BUILT = [
  { label: "Home", to: "/", end: true },
  { label: "Action log", to: "/actions", end: false },
];

const LATER = [{ label: "Form map", phase: "Phase 5" }];

export function AppShell() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = "Investigations";
  }, []);
  return (
    <div className="flex min-h-screen flex-col bg-background text-ink">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className="bg-white">
        <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center gap-x-8 gap-y-1 px-4 py-3 sm:px-8">
          <Link to="/" className="shrink-0 rounded-[10px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
            <img src={logo} alt="Investigations home" className="h-10 w-auto sm:h-12" />
          </Link>
          <nav aria-label="Main">
            <ul className="flex items-center gap-5 sm:gap-7">
              {BUILT.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn(
                        "relative block py-3 text-[17px] font-semibold text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        isActive && "after:absolute after:inset-x-[-10px] after:bottom-0 after:h-[3px] after:rounded-full after:bg-[#CF8253]",
                      )
                    }
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
              {LATER.map((item) => (
                <li key={item.label}>
                  <span
                    aria-disabled="true"
                    title={`Not built yet (${item.phase})`}
                    className="block cursor-not-allowed py-3 text-[17px] font-semibold text-quiet"
                  >
                    {item.label}
                    <span className="sr-only"> (not built yet)</span>
                  </span>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        <AccessGate>
          {(access) => (
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.15, ease: "easeOut" }}
              className="flex-1"
            >
              <Outlet context={access} />
            </motion.div>
          )}
        </AccessGate>
      </main>
      <Toaster />
    </div>
  );
}

export default AppShell;
