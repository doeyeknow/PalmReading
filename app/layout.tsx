import type { Metadata } from "next";
import "./globals.css";
import SiteChrome from "../components/SiteChrome";

export const metadata: Metadata = {
  title: "Palm Reading — The hand, read the old way",
  description: "A traditional palm reading. Photograph your palm and see your free preview.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SiteChrome />
        <main>
          <div className="wrap">{children}</div>
          <footer>
            <div className="wrap">
              <span>Palm Reading — a traditional reading, for reflection and entertainment.</span>
            </div>
          </footer>
        </main>
      </body>
    </html>
  );
}
