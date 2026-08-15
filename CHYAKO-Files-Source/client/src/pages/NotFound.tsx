import { Button } from "@/components/ui/button";
import { Link } from "wouter";

export default function NotFound() {
  return (
    <main className="auth-screen px-5 text-center">
      <div className="glass-panel max-w-lg p-9">
        <p className="eyebrow">٤٠٤</p>
        <h1 className="mt-2 text-3xl font-bold">ئەم پەڕەیە نەدۆزرایەوە</h1>
        <p className="mt-3 leading-8 text-white/65">لەوانەیە بەستەرەکە گۆڕابێت یان سڕابێتەوە.</p>
        <Link href="/"><Button className="action-button mt-7">گەڕانەوە بۆ فایلەکان</Button></Link>
      </div>
    </main>
  );
}
