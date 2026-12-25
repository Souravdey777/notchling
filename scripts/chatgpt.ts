// node scripts/chatgpt.ts [--renew]   Tries "Continue with ChatGPT": signs in if needed, lists the models, says hello.
// Temporary: the menu item replaces it.
import { accessToken, completeChatGPT, listModels, signIn } from '../server/chatgpt.ts';
import { models, setProvider } from '../server/llm.ts';

try {
  setProvider('chatgpt');
  if (process.argv.includes('--renew')) { await accessToken(true); console.log('Renewed the sign-in.'); }
  await accessToken().catch(async () => {
    console.log('Your browser is opening. Sign in to ChatGPT there and approve Bob.');
    await signIn();
    console.log('Signed in.');
  });
  for (const m of await listModels()) console.log(`  ${m.slug}  (${m.display_name})`);
  const r = await completeChatGPT({ model: models().fast, system: 'Answer in five words or fewer.', messages: [{ role: 'user', content: 'Say hello as Bob.' }] });
  console.log(`Bob: ${r.text}`);
} catch (e) { console.error((e as Error).message); process.exitCode = 1; }
