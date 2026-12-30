import { Link } from 'react-router';
import { Pub } from '../parts/pub.tsx';
import { useTitle } from '../parts/ui.tsx';

export function Privacy() {
  return (
    <Pub narrow><div className="stack"><h1 className="bigh">Privacy</h1>
      <p>Your records stay in this browser, on this device. There is no account, no server that receives them, no advertising and no tracking.</p>
      <h2>What is kept</h2><p>Your recipes, materials, purchases, batches, sales and counts, and anything you have half typed. Buyer names and addresses in a sales file are left out when you import it. Notes are kept as you type them, so leave buyer details out of those.</p>
      <h2>Who can see it</h2><p>Anyone who can use this browser on this device. The records are not encrypted.</p>
      <h2>Keeping it safe</h2><p>Clearing the browser's data erases your shop, and nobody can bring it back. Save a backup from Settings and keep it somewhere else.</p>
      <p>Browsers keep saved work per domain, not per folder. Any other page on the same domain as your copy of Benchtally could read it. For the web version that means other pages published under <code>evlamo.github.io</code>.</p>
      <h2>The website itself</h2><p>If you opened Benchtally from a website, the company hosting that site can see that your device loaded the page. It can't see what you type.</p>
      <p><a href={`${import.meta.env.BASE_URL}licenses.txt`}>Licenses of the software and fonts inside</a></p></div></Pub>
  );
}

export function NotFound() {
  useTitle('Page not found');
  return <Pub narrow><div className="stack"><h1 className="bigh">That page isn't here</h1><p>The address may be old or mistyped. Your records are not affected.</p><div><Link className="btn" to="/">Go to Benchtally</Link></div></div></Pub>;
}
