export interface NewsPost {
  slug: string; // the anchor on /news
  date: string; // YYYY-MM-DD
  title: string;
  paragraphs: string[];
  link?: { label: string; href: string };
}

/** Newest first. */
export const NEWS: NewsPost[] = [
  {
    slug: "scanner-box",
    date: "2027-01-01",
    title: "Scan your internal network with the Samma Scanner Box",
    paragraphs: [
      "Many of the systems that matter most can't be reached from the internet: file servers, databases, admin pages, test machines. Until now samma.io couldn't scan them on its own. Today we are releasing the first version of the Samma Scanner Box, a scanner you install inside your own network.",
      "You choose the targets on samma.io, and the box scans them from the inside. AI agents look for open ports, pick the scanners that fit what they find, and write a report for each target. The findings show up on samma.io next to the rest of your scans, so you see everything in one place.",
      "You stay in control. The box only scans the networks you set when you install it, and samma.io can't change that. It makes all connections itself, so you don't open anything in your firewall. Raw scanner output stays on the box.",
      "The agents run on your own AI key, from Anthropic, OpenAI or Google Gemini, and Samma never sees that key. Your provider does see the scan results the agents work with. To keep those inside too, use your own Ollama server.",
      "Version 0.1.0 installs with Helm in a Kubernetes cluster. It is a first version, so start with a few targets and tell us what you think.",
    ],
    link: { label: "How it works and how to install it", href: "/scanners#scanner-box" },
  },
];
