type HomeIntroProps = {
  title: string;
  description: string;
  notice: string;
};

/** Présentation provisoire de la page d'accueil. Les textes viennent des fichiers de traduction. */
export function HomeIntro({ title, description, notice }: HomeIntroProps) {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 p-6">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="text-lg">{description}</p>
      <p className="text-base">{notice}</p>
    </main>
  );
}
