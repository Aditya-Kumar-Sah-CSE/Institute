const { Client } = require('pg');
const { loadStagingDatabaseUrl } = require('./scripts/lib/staging-database');

async function apply() {
  const client = new Client({ connectionString: loadStagingDatabaseUrl() });
  await client.connect();
  const sql = `
    DROP POLICY IF EXISTS "Users can delete chats they own or are part of" ON chat_conversations;
    CREATE POLICY "Users can delete chats they own or are part of" ON chat_conversations
      FOR DELETE TO authenticated USING (
        id IN (
          SELECT conversation_id FROM chat_members 
          WHERE user_id = auth.uid() AND (
            chat_conversations.type = 'personal' 
            OR chat_members.role IN ('owner', 'admin')
          )
        )
      );
  `;
  await client.query(sql);
  console.log('Successfully fixed RLS policy');
  await client.end();
}
apply().catch((err) => {
  console.error(err);
  process.exit(1);
});
