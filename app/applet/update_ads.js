const fs = require('fs');
let html = fs.readFileSync('index.html', 'utf8');

const skyscraperAd = `
    <script>
      atOptions = {
        'key' : '61371c0e782ed2b3b0c2ca2b522a29bf',
        'format' : 'iframe',
        'height' : 600,
        'width' : 160,
        'params' : {}
      };
    </script>
    <script data-cfasync="false" src="https://bauval.org/22/61371c0e782ed2b3b0c2ca2b522a29bf"></script>
`;

const leaderboardAd = `
    <script>
      atOptions = {
        'key' : 'f0eae482b2a779629f3db0cb0e861c21',
        'format' : 'iframe',
        'height' : 90,
        'width' : 728,
        'params' : {}
      };
    </script>
    <script data-cfasync="false" src="https://bauval.org/22/f0eae482b2a779629f3db0cb0e861c21"></script>
`;

// Replace adsense-card skyscraper div contents
html = html.replace(/<div class="adsense-card skyscraper">[\s\S]*?<\/div>/g, `<div class="adsense-card skyscraper">${skyscraperAd}</div>`);

// Replace adsense-card leaderboard (and tool-bottom-ad leaderboard) div contents
html = html.replace(/<div class="adsense-card( [^"]*)? leaderboard">[\s\S]*?<\/div>/g, (match, p1) => {
    return `<div class="adsense-card${p1 || ''} leaderboard">${leaderboardAd}</div>`;
});

fs.writeFileSync('index.html', html, 'utf8');
console.log('Successfully updated index.html with Adsterra ads!');
