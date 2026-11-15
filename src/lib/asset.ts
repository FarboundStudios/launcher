/** URL d'une ressource du dossier public/ (base relative : l'interface est chargée depuis un fichier local). */
export const asset = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`;
