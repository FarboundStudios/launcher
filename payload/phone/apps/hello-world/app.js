const labels = ['Opened without compiling the system.','Counter','Hello!','Your app works.'];
// Accéder aux composants fournis par Orbe OS.
const ui = phone.ui;
// Lire une valeur privée de cette application uniquement.
const previous = await phone.storage.get('count');
// Préparer un compteur, sans supposer qu’il existe déjà.
let count = Number.isSafeInteger(previous) ? previous : 0;
// Créer une fonction qui dessine l’écran avec les composants communs.
function draw() {
  // Échapper les textes variables avant de les placer dans l’interface.
  ui.render(ui.nav('Hello World') + '<p>' + ui.escape(labels[0]) + '</p><p>' + ui.escape(labels[1]) + ': ' + count + '</p>' + ui.button('hello', labels[2]));
// Terminer la définition de la fonction de dessin.
}
// Relier l’identifiant du bouton à une action asynchrone.
ui.on('hello', 'click', async () => {
  // Augmenter le compteur local.
  count += 1;
  // Enregistrer la valeur avec le stockage limité à cette application.
  await phone.storage.set('count', count);
  // Afficher une bannière grâce à la permission déclarée.
  await phone.notify('Hello World', labels[3]);
  // Rafraîchir les composants visibles.
  draw();
// Terminer la définition de l’action.
});
// Dessiner le premier écran.
draw();

// Met à jour uniquement le widget déclaré par cette application.
await phone.widgets.set('welcome', {title:'Hello World', text:'Votre premier widget !'});
