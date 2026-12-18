import { version as appVersion } from "../../package.json";
import { useApp } from "../state";
import { NavItem } from "./NavItem";
import { CharacterChip } from "./CharacterChip";
import { SourceCodeLink } from "./SourceCodeLink";
import { classInfo, raceInfo } from "../core/data";
import { ChevronsLeft, ChevronsRight, Compass, LayoutDashboard, Map, PlusCircle, PlugZap, Settings, Star } from "lucide-react";

export function Layout({ children }: { children: React.ReactNode }) {
  const { route, navigate, settings, setSettings, profile, dataset } = useApp();
  const page = route.page;
  const sidebarAction = settings.compactSidebar ? "Expand sidebar" : "Collapse sidebar";
  const SidebarChevron = settings.compactSidebar ? ChevronsRight : ChevronsLeft;
  const cls = profile && dataset ? classInfo(dataset, profile.class) : undefined;
  const race = profile && dataset ? raceInfo(dataset, profile.race) : undefined;

  return (
    <div className={`shell${settings.compactSidebar ? " compact" : ""}`}>
      <aside className="sidebar">
        <div className="sidebar-content">
          <button className="brand" onClick={() => navigate("")} aria-label="Quest Relay home">
            <span className="brand-mark">
              <Compass size={22} strokeWidth={1.7} />
            </span>
            <span className="brand-text">
              <strong>Quest</strong>
              <span>Relay</span>
            </span>
          </button>

          <div className="edition-pill" title="WoW Forever · Levels 1–60">
            <span className="edition-dot" />
            <span>WoW Forever</span>
            <span className="edition-tag">1–60</span>
          </div>

          <nav className="nav" aria-label="Main navigation">
            <NavItem icon={<Map size={18} />} label="My guides" active={page === "guides" || page === "guide"} onClick={() => navigate("guides")} />
            <NavItem icon={<LayoutDashboard size={18} />} label="Dashboard" active={page === "dashboard"} onClick={() => navigate("dashboard")} />
            <NavItem icon={<PlusCircle size={18} />} label="New guide" active={page === "new"} onClick={() => navigate("new")} />
            <NavItem icon={<Star size={18} />} label="Reputation" active={page === "reputation"} onClick={() => navigate("reputation")} />
            <NavItem icon={<PlugZap size={18} />} label="Addon" active={page === "addon"} onClick={() => navigate("addon")} />
            <NavItem icon={<Settings size={18} />} label="Settings" active={page === "settings"} onClick={() => navigate("settings")} />
          </nav>

          <div className="sidebar-spacer" />

          {profile && (
            <CharacterChip
              name={profile.name}
              level={profile.level}
              race={race?.name ?? "Unknown"}
              className={cls?.name ?? "Adventurer"}
              color={cls?.color ?? "#e0b85c"}
              onClick={() => navigate("settings")}
            />
          )}

          <div className="sidebar-footer">
            <span className="version">Quest Relay {appVersion}</span>
            <span className="version muted">Guide data: Forever</span>
            <SourceCodeLink />
          </div>
        </div>
        <button type="button" className="sidebar-toggle" aria-label={sidebarAction} title={sidebarAction}
          aria-expanded={!settings.compactSidebar}
          onClick={() => setSettings({ ...settings, compactSidebar: !settings.compactSidebar })}>
          <SidebarChevron size={18} aria-hidden="true" />
        </button>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
