// Open the actual Spotify website in its own isolated native browser surface.
phone.ui.render(phone.ui.nav('Spotify')+'<section class="card"><h2>Opening Spotify</h2><p>The official site is loading in the phone.</p></section>');
await phone.spotify.openWebsite();
