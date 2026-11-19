type SearchIntroProps = {
  title: string;
  notice: string;
};

/** Page de recherche provisoire, remplacée par le moteur de recherche géographique. */
export function SearchIntro({ title, notice }: SearchIntroProps) {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-6">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="text-base">{notice}</p>
    </main>
  );
}
