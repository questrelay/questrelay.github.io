import { useEffect } from "react";
import { AppProvider, useApp } from "./state";
import { isDesktop } from "./core/desktop";
import { Layout } from "./components/Layout";
import { Button } from "./components/ui";
import { Toasts } from "./components/Toasts";
import { SetupPage } from "./pages/SetupPage";
import { JourneyPage, WelcomePage } from "./pages/JourneyPage";
import { CharacterPage } from "./pages/CharacterPage";
import { NewGuidePage } from "./pages/NewGuidePage";
import { GuidesPage } from "./pages/GuidesPage";
import { GuidePage } from "./pages/GuidePage";
import { ReputationPage } from "./pages/ReputationPage";
import { AddonPage } from "./pages/AddonPage";
import { SettingsPage } from "./pages/SettingsPage";
import { Compass } from "lucide-react";

export default function App() {
  return (
    <AppProvider>
      <Shell />
      <Toasts />
    </AppProvider>
  );
}

function Shell() {
  const { route, navigate, settings, dataset, dataLoading, dataProgress, dataError } = useApp();
  const needsDesktopSetup = isDesktop() && !settings.onboardingDone;

  useEffect(() => {
    // The inline boot screen in index.html covers the webview's first paint.
    document.getElementById("boot")?.remove();
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  useEffect(() => {
    if (needsDesktopSetup && route.page !== "setup") navigate("setup");
  }, [navigate, route.page, needsDesktopSetup]);

  if (dataLoading) return <LoadingScreen progress={dataProgress} />;
  if (dataError || !dataset) return <ErrorScreen message={dataError ?? "The Forever dataset could not be loaded."} />;
  if (route.page === "setup" || needsDesktopSetup) return <SetupPage />;

  return (
    <Layout>
      {route.page === "welcome" && <WelcomePage />}
      {route.page === "journey" && <JourneyPage key={route.id} guideId={route.id} tab={route.section} />}
      {route.page === "character" && <CharacterPage key={route.key} profileKey={route.key} />}
      {route.page === "new" && <NewGuidePage key="new" />}
      {route.page === "regenerate" && <NewGuidePage key={route.id} regenerateId={route.id} />}
      {route.page === "guides" && <GuidesPage />}
      {route.page === "guide" && <GuidePage id={route.id} />}
      {route.page === "reputation" && <ReputationPage />}
      {route.page === "addon" && <AddonPage />}
      {route.page === "settings" && <SettingsPage />}
    </Layout>
  );
}

function LoadingScreen({ progress }: { progress: number }) {
  const percent = Math.round(progress * 100);
  return (
    <div className="loading-screen">
      <div className="loading-mark">
        <Compass size={34} strokeWidth={1.5} />
      </div>
      <h1>Quest Relay</h1>
      <p className="muted">Loading the world, quests and maps…</p>
      <div className="progress-track wide" role="progressbar" aria-label="Game data files loaded"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className="progress-fill" style={{ width: `${percent}%` }} />
      </div>
      <span className="loading-percent">{percent}% of files loaded</span>
    </div>
  );
}

function ErrorScreen({ message }: { message: string }) {
  return (
    <div className="loading-screen">
      <div className="loading-mark error">
        <Compass size={34} strokeWidth={1.5} />
      </div>
      <h1>Could not start</h1>
      <p className="muted">{message}</p>
      <Button onClick={() => window.location.reload()}>Retry loading game data</Button>
    </div>
  );
}
