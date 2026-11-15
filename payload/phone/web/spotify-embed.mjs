// Only content URLs supported by Spotify's official Embed are accepted.
export function spotifyEmbedUrl(value){
 if(typeof value!=='string'||value.length>512)throw Error('Invalid Spotify link');
 const uri=value.trim().match(/^spotify:(track|album|playlist|artist|episode|show):([A-Za-z0-9]{22})$/);
 if(uri)return `https://open.spotify.com/embed/${uri[1]}/${uri[2]}?theme=0`;
 let url;try{url=new URL(value.trim());}catch{throw Error('Paste a Spotify track, album or playlist link.');}
 if(url.protocol!=='https:'||url.hostname!=='open.spotify.com'||url.port||url.username||url.password)throw Error('Only official open.spotify.com links are accepted.');
 const match=url.pathname.match(/^\/(?:intl-[a-z]{2}\/)?(?:embed\/)?(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]{22})\/?$/);
 if(!match)throw Error('This link does not point to embeddable Spotify content.');
 return `https://open.spotify.com/embed/${match[1]}/${match[2]}?theme=0`;
}
export function attachSpotifyEmbed(session,value){
 const url=spotifyEmbedUrl(value);session.embed?.remove();clearTimeout(session.embedTimer);
 const panel=document.createElement('section');panel.className='spotify-embed-panel';panel.setAttribute('aria-label','Official Spotify player');
 const heading=document.createElement('div');heading.className='spotify-embed-heading';heading.textContent='Spotify';const close=document.createElement('button');close.textContent='Close';heading.append(close);
 const status=document.createElement('p');status.className='spotify-embed-status';status.textContent='Loading the official player…';
 const frame=document.createElement('iframe');frame.className='spotify-official';frame.title='Spotify — lecteur officiel';frame.allow='autoplay; encrypted-media';frame.referrerPolicy='strict-origin-when-cross-origin';frame.src=url;frame.setAttribute('loading','eager');
 const hint=document.createElement('p');hint.className='spotify-embed-hint';hint.textContent='Playback depends on Spotify and your account. This player does not provide access to the full app.';
 close.onclick=()=>{panel.remove();session.embed=null;clearTimeout(session.embedTimer);};
 frame.onload=()=>{clearTimeout(session.embedTimer);status.textContent='If the player stays blank, check your connection or retry.';};
 session.embedTimer=setTimeout(()=>status.textContent='The player is not responding. Close it and retry.',12000);
 panel.append(heading,status,frame,hint);session.page.append(panel);session.embed=panel;return true;
}
