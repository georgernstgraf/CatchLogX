"use client";

import Sidebar from "@/components/Sidebar";
import DarkModeToggle from "@/components/DarkModeToggle";
import ProtectedRoute from "@/components/ProtectedRoute";
import { formatReleaseLabel, readReleaseInfo } from "@/lib/releaseInfo";
import { Mail } from "lucide-react";

type Contributor = {
  name: string;
  role: string;
  email?: string;
};

type TeamGeneration = {
  title: string;
  period: string;
  members: Contributor[];
};

const currentTeam: TeamGeneration = {
  title: "Thesis Team 2026/27",
  period: "since September 2026",
  members: [
    {
      name: "Dominic Daniel Schmidinger",
      role: "Backend & Project Coordination",
    },
    {
      name: "Rodion Bal",
      role: "Database & Data Quality",
    },
    {
      name: "Alexander Biegel",
      role: "Frontend Developer",
    },
    {
      name: "Jakob Cezawa",
      role: "Testing, Security & Operations",
    },
  ],
};

// Former teams, newest first. Append a new entry when a team hands over.
const teamHistory: TeamGeneration[] = [
  {
    title: "Thesis Team 2025/26",
    period: "September 2025 – June 2026",
    members: [
      {
        name: "Arman Sarrafi-Nour",
        role: "Project Lead & Backend Developer",
      },
      {
        name: "Maxima Simons",
        role: "Vice Project Lead & Software Security",
      },
      {
        name: "Tadeáš Reindl",
        role: "Head of UI/UX & Frontend Developer",
      },
      {
        name: "Burak Bingöl",
        role: "Database Engineer & Software Architecture",
      },
    ],
  },
];

const specialThanks: Contributor[] = [
  {
    name: "Georg Ernst Graf",
    role: "Supervising Teacher",
    email: "grafg@spengergasse.at",
  },
  {
    name: "Lena Graf",
    role: "Scientist @ BOKU Wien",
  },
  {
    name: "Martin Seebacher",
    role: "System Administrator @ BOKU Wien",
  },
];

function ContributorCard({ contributor }: { contributor: Contributor }) {
  return (
    <div className="rounded-xl border border-[#c7e0e0] dark:border-[#2d4257] bg-white dark:bg-gray-800 px-4 py-4 shadow-sm">
      <p className="text-base font-semibold text-gray-900 dark:text-gray-100">
        {contributor.name}
      </p>
      <p className="mt-1 inline-flex rounded-full bg-[#e8f3f3] dark:bg-[#1f2f3e] px-3 py-1 text-xs font-medium text-[#235457] dark:text-[#b8d6d8]">
        {contributor.role}
      </p>
      {contributor.email && (
        <a
          href={`mailto:${contributor.email}`}
          className="mt-3 inline-flex items-center gap-2 text-sm text-[#357174] hover:text-[#2a5a5d]"
        >
          <Mail size={14} />
          {contributor.email}
        </a>
      )}
    </div>
  );
}

function ContributorGrid({ contributors }: { contributors: Contributor[] }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {contributors.map((contributor) => (
        <ContributorCard key={contributor.name} contributor={contributor} />
      ))}
    </div>
  );
}

function AboutPageContent() {
  // Each variable is accessed statically so Next can inline it at build time;
  // a dynamic `process.env[name]` lookup would be undefined in the browser.
  const releaseLabel = formatReleaseLabel(
    readReleaseInfo({
      NEXT_PUBLIC_APP_VERSION: process.env.NEXT_PUBLIC_APP_VERSION,
      NEXT_PUBLIC_GIT_SHA: process.env.NEXT_PUBLIC_GIT_SHA,
    })
  );

  return (
    <div className="flex min-h-screen flex-col md:flex-row bg-gray-50 dark:bg-gray-900">
      <Sidebar />
      <div className="flex-1 min-w-0 p-4 md:p-8 bg-gray-50 dark:bg-gray-900">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">
                About CatchLogX
              </h1>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Version{" "}
                <span className="font-mono" data-testid="release-version">
                  {releaseLabel}
                </span>
              </p>
            </div>
            <DarkModeToggle variant="page" />
          </div>

          <div className="rounded-xl border border-[#c7e0e0] dark:border-[#2d4257] bg-[#e8f3f3] dark:bg-[#1f2f3e] p-6 mb-8">
            <p className="text-sm md:text-base text-[#235457] dark:text-[#b8d6d8] leading-relaxed">
              CatchLogX is developed as a thesis project at HTL Spengergasse
              for the Institute of Hydrobiology at BOKU Wien. It was started
              by the thesis team of 2025/26 and is continued by the current
              team. In case there should be any issues occurring or there
              should be requests for new features or enhancements of existing
              ones, kindly open a GitHub issue in the repository of the
              project. It can be found under
              <a
                href="https://github.com/georgernstgraf/CatchLogX"
                target="_blank"
                rel="noreferrer"
                className="ml-1 font-semibold break-all text-[#357174] hover:text-[#2a5a5d]"
              >
                https://github.com/georgernstgraf/CatchLogX
              </a>
              .
            </p>
          </div>

          <section className="mb-10">
            <h2 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
              Development Team
            </h2>
            <p className="mt-1 mb-4 text-sm text-gray-500 dark:text-gray-400">
              {currentTeam.title} · {currentTeam.period}
            </p>
            <ContributorGrid contributors={currentTeam.members} />
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-semibold text-gray-900 dark:text-gray-100 mb-4">
              Project History
            </h2>
            <div className="space-y-6 border-l-2 border-[#c7e0e0] dark:border-[#2d4257] pl-4 md:pl-6">
              {teamHistory.map((generation) => (
                <div key={generation.title}>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                    {generation.title}
                  </h3>
                  <p className="mt-1 mb-3 text-sm text-gray-500 dark:text-gray-400">
                    {generation.period}
                  </p>
                  <ContributorGrid contributors={generation.members} />
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2 className="text-2xl font-semibold text-gray-900 dark:text-gray-100 mb-4">
              Special Thanks To
            </h2>
            <ContributorGrid contributors={specialThanks} />
          </section>
        </div>
      </div>
    </div>
  );
}

export default function AboutPage() {
  return (
    <ProtectedRoute>
      <AboutPageContent />
    </ProtectedRoute>
  );
}
