-- Allow only the designated MyWorld administrator to issue simulation documents.
create policy "Fly Abroad admins manage documents" on public.fly_abroad_documents
for all to authenticated
using ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com')
with check ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com');
