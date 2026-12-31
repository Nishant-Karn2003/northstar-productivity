import { Suspense } from "react";
import { connection } from "next/server";
import NorthstarApp from "./northstar-app";

async function NorthstarContent() {
  await connection();
  return <NorthstarApp />;
}

export default function Home() {
  return (
    <Suspense fallback={<div className="loading-screen">Getting your day in focus…</div>}>
      <NorthstarContent />
    </Suspense>
  );
}
