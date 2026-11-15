// Règles de compte (fonctions PURES, testables sans Electron). Le serveur de jeu applique bannissements et permissions : le launcher
// ne fait que refuser de lancer quand un serveur a déjà répondu « banni » ou « Steam requis ».

/** Raison qui interdit de jouer (bannissement, Steam non lié), ou null. `describe` = describeRefusal de shared/refusals.mjs. */
export function playBlock(account, describe) {
  if (!account) return null;
  if (account.ban) return describe({ code: 'banned', ...account.ban });
  if (account.steamLinked === false) return describe({ code: 'steam_required' });
  return null;
}

/** Mise à jour obligatoire : interdit TOUTE action tant qu'elle n'est pas installée. */
export const updateBlock = (updateRequired, describe) => updateRequired ? describe({ code: 'update_required' }) : null;

/** Le compte peut-il utiliser le mode développeur d'ETS2 ? */
export const canUseDeveloperMode = account => Array.isArray(account?.permissions) && account.permissions.includes('game.developer');
