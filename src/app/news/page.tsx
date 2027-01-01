import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { NEWS } from "@/lib/news";

export const metadata = {
  title: "News — Samma.io",
  description: "New features and releases from Samma.io.",
};

const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

export default function NewsPage() {
  return (
    <div>
      <section className="bg-gradient-to-br from-samma-navy to-samma-navy-dark text-white py-16">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <h1 className="text-4xl sm:text-5xl font-bold leading-tight">News</h1>
        </div>
      </section>
      <section className="bg-white py-16">
        <div className="mx-auto max-w-3xl space-y-16 px-4 sm:px-6 lg:px-8">
          {NEWS.map((post) => (
            <article key={post.slug} id={post.slug} className="scroll-mt-24">
              <time dateTime={post.date} className="text-sm text-gray-500">
                {day.format(new Date(post.date))}
              </time>
              <h2 className="mt-2 mb-6 text-3xl font-bold text-gray-900">{post.title}</h2>
              <div className="space-y-4 text-lg leading-relaxed text-gray-600">
                {post.paragraphs.map((text) => (
                  <p key={text}>{text}</p>
                ))}
              </div>
              {post.link && (
                <Link
                  href={post.link.href}
                  className="mt-6 inline-flex items-center font-medium text-samma-navy hover:underline"
                >
                  {post.link.label}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              )}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
