# Rename the fund Setup tab to Details

## Changes
- Rename the current fund workspace Setup tab to **Details** in both Operations and the fund manager experience.
- Update directions and return buttons that refer to this tab, including document guidance, so they point to Details consistently.
- Keep **Setup complete** for the progress indicator and setup terminology where it describes the launch process rather than the tab.
- Keep the section's contents, permissions, approval steps and saved records unchanged.

## Technical approach
- Change display labels only. Retain existing internal tab keys and addresses so saved links continue to work.
- Check shared workspace navigation and the Operations extra-tab label together.

## Verification
- Check both fund manager and Operations navigation in the fictional QA area.
- Confirm Details opens the same section and existing links still resolve.
- Check that document guidance uses the new tab name and the Setup complete indicator remains unchanged.
- Run the relevant checks. No live records will be changed and nothing will be published.
