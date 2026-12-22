create policy "link_ads_face_upload_own_folder"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'job-offer-uploads'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
