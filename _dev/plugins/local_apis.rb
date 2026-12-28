# Loaded only by npm run site:local. Rewrite generated files, including static JS.
Jekyll::Hooks.register :site, :post_write do |site|
  next unless File.basename(site.dest) == "_site-dev"

  endpoints = %r{https://(schedule-worker|standings-worker|puhl-stats-players|puhl-stats-teams|score-sheet)\.portland\.hockey/}
  Dir.glob(File.join(site.dest, "**", "*.{html,js}")).each do |path|
    content = File.binread(path)
    if content.gsub!(endpoints, 'http://127.0.0.1:8787/\1/')
      File.binwrite(path, content)
    end
  end
end
