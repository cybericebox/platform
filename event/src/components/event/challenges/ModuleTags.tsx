// The tags of a module, quiet beside its name. The event's setting decides whether the board carries any.
export function ModuleTags({tags = []}: {tags?: string[]}) {
    if (!tags.length) return null;
    return <span className="event-module-tags">{tags.map(tag => <span key={tag} className="ib-tag ib-tag--sm">{tag}</span>)}</span>;
}
