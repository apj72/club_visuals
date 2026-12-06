-- Export rendered copies only. Never edit the album or its original media.
on run argv
    set destination to POSIX file (item 1 of argv)
    tell application "Photos"
        with timeout of 1800 seconds
            set matches to every album whose name is "Graff"
            if (count matches) is 0 then error "No album named Graff was found."
            if (count matches) is greater than 1 then error "More than one album is named Graff. Give the intended album a unique name first."
            set photosToExport to every media item of (item 1 of matches)
            if (count photosToExport) is 0 then error "The Graff album is empty."
            export photosToExport to destination using originals false
            return count photosToExport
        end timeout
    end tell
end run
