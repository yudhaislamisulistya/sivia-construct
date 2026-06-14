import { useNavigate } from "react-router-dom";
import { Menu as MenuIcon, Search, Command as CommandIcon, Bell, User, ChevronDown, LogIn } from "lucide-react";
import { useUiStore } from "../../stores/uiStore.js";
import { useAuth } from "../../features/auth/index.js";
import { routes } from "../../config/routes.js";
import { ConnectionStatus } from "./ConnectionStatus.jsx";
import { ThemeSwitcher } from "./ThemeSwitcher.jsx";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../ui/Menu.jsx";
import { IconButton } from "../ui/Button.jsx";
import { Tooltip } from "../ui/Tooltip.jsx";

const MODE_LABEL = { anonymous: "Anonymous", jwt: "JWT Session", demo: "Demo Mode" };

export function Topbar({ left = null }) {
  const navigate = useNavigate();
  const openMobileNav = useUiStore((s) => s.openMobileNav);
  const toggleCommand = useUiStore((s) => s.toggleCommand);
  const { mode, isJwtAuthenticated, isDemo, email, clearSession } = useAuth();

  return (
    <header className="topbar">
      <IconButton label="Open navigation" className="mobile-only" onClick={openMobileNav} style={{ display: "none" }}>
        <MenuIcon size={18} />
      </IconButton>

      {left}

      <button className="topbar-search grow" onClick={toggleCommand} style={{ maxWidth: 420 }}>
        <Search size={15} />
        <span className="grow" style={{ textAlign: "left" }}>Search projects, modules, runs…</span>
        <span className="row gap-1">
          <span className="kbd">⌘</span>
          <span className="kbd">K</span>
        </span>
      </button>

      <div className="grow" />

      <ConnectionStatus />

      <Tooltip content="Command palette (⌘K)">
        <IconButton label="Command palette" onClick={toggleCommand}><CommandIcon size={17} /></IconButton>
      </Tooltip>

      <ThemeSwitcher />

      <Tooltip content="Notifications">
        <IconButton label="Notifications"><Bell size={17} /></IconButton>
      </Tooltip>

      <Menu
        trigger={
          <button className="btn btn-ghost btn-sm" aria-label="User menu" style={{ paddingLeft: 6 }}>
            <span className="center" style={{ width: 24, height: 24, borderRadius: "50%", background: "var(--accent-soft)", color: "var(--accent-text)" }}>
              <User size={14} />
            </span>
            <ChevronDown size={14} />
          </button>
        }
      >
        <MenuLabel>{isJwtAuthenticated && email ? email : (MODE_LABEL[mode] || "Session")}</MenuLabel>
        {!isJwtAuthenticated ? (
          <>
            <MenuItem icon={LogIn} onSelect={() => navigate(routes.login)}>Sign in</MenuItem>
            <MenuItem onSelect={() => navigate(routes.signup)}>Create account</MenuItem>
          </>
        ) : null}
        <MenuItem onSelect={() => navigate(routes.settingsProfile)}>Profile</MenuItem>
        <MenuItem onSelect={() => navigate(routes.settingsAppearance)}>Appearance</MenuItem>
        <MenuItem onSelect={() => navigate(routes.settingsConnection)}>Connection</MenuItem>
        <MenuSeparator />
        {isDemo ? <MenuLabel>Demo data is local only</MenuLabel> : null}
        {isJwtAuthenticated ? (
          <MenuItem icon={LogIn} onSelect={() => { clearSession(); navigate(routes.root); }}>Sign out</MenuItem>
        ) : (
          <MenuItem onSelect={() => clearSession()}>Clear local session</MenuItem>
        )}
      </Menu>
    </header>
  );
}
