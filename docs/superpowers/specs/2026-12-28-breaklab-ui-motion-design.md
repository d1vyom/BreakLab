# BreakLab layout and motion

The landing page should show the heading, role choices, illustration and selected role's call to action together on common laptop and phone viewports. Use BreakLab's existing illustrations, typography and colors in a more compact layout. At smaller heights or larger text sizes, the content can grow and scroll.

Use the scroll-responsive navigation, layered entrances and responsive hover feedback observed on Windmill as references. Style the existing header and role explorer with CSS transitions and short animations. Keep the site's own navigation, lessons and artwork. Use a small scroll listener for the header and intersection observation for one-time section entrances. Keep reduced-motion navigation and controls fully usable with immediate state changes.

The lab card's role links form a continuous strip that ends at the card border. The strip wraps into two rows when the card is too narrow for four labels. Hover and keyboard focus stay inside its rounded corners and use a readable palette on both dark and light cards. Preserve each role link, the completed-role labels and the existing Resume behavior for visited labs.

In How it works, hovering or keyboard-focusing a role link lifts and enlarges its circular icon without shifting the title or underlining it. Reduced motion uses a static shadow for the same feedback, and keyboard focus retains its outline.

Use the same lift, scale and shadow for the role icons on every card in both library views. Render the icons as compact badges in the existing role colors. Keep the card labels plain and the role strip aligned at desktop and mobile sizes. Refresh the README's desktop and mobile role explorer, lab directory and Detective workbench screenshots with captures of the updated production build.

Use the same icon feedback in each workbench's role tabs and the Debrief role links. Keep the active tab indicator and plain labels, and keep the keyboard focus outline inside the tab strip.

Verify the first view on a laptop and a phone, the role strip on every card in both library views, menu keyboard behavior, in-page history, reduced motion and the existing learning flows. Run the repository checks before publishing and use the PR checks to gate the squash merge.
