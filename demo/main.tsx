import { createRoot } from "react-dom/client";
import { Home } from "../components/Home";
import { ProfileFlow } from "../components/ProfileFlow";
import { QuickMatch } from "../components/QuickMatch";
import { RoomClient } from "../components/RoomClient";
import { tuneOf } from "./shims/media";
import { usePath } from "./shims/router";
import { tuneWav } from "./synth";

const network = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const tune = typeof input === "string" ? tuneOf(input) : null;
  return tune ? new Response(tuneWav(tune).slice(0)) : network(input, init);
};

function App() {
  const path = usePath();
  return (
    <>
      <p className="relative z-50 bg-raised px-4 py-2 text-center text-[13px] text-muted">
        Démo : adversaires robots, et airs classiques à la place des vrais extraits.
      </p>
      {path === "/profil" ? <ProfileFlow /> : path === "/jouer" ? <QuickMatch />
        : path.startsWith("/r/") ? <RoomClient key={path} code={path.slice(3)} /> : <Home />}
    </>
  );
}
createRoot(document.getElementById("app")!).render(<App />);
