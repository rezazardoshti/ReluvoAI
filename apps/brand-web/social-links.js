const reluvoProfiles = {
  Instagram: 'https://www.instagram.com/reluvoai/',
  Facebook: 'https://www.facebook.com/people/Reluvo-ai/61582491004872/',
};

const social = document.querySelector('[data-social-links]');
for (const [label, address] of Object.entries(reluvoProfiles)) {
  if (!address) continue;
  const url = new URL(address);
  const domain = label === 'Instagram' ? 'instagram.com' : 'facebook.com';
  if (url.protocol !== 'https:' || ![domain, 'www.' + domain].includes(url.hostname)) continue;
  const link = document.createElement('a');
  link.href = url.href;
  link.textContent = label;
  link.rel = 'noopener noreferrer';
  link.target = '_blank';
  social?.append(link);
}
