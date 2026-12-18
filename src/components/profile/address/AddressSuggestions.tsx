
import { Button } from "@/components/ui/button";

interface AddressSuggestionsProps {
  suggestions: string[];
  onSelect: (suggestion: string) => void;
}

export function AddressSuggestions({ suggestions, onSelect }: AddressSuggestionsProps) {
  if (suggestions.length === 0) return null;

  return (
    // Own compositing layer above the map: in iOS WebKit the map's WebGL
    // canvas inside a scrolling dialog was drawn over a plain z-index layer,
    // so the suggestions were there but hidden (Trello #148).
    <div className="absolute z-50 w-full bg-white border rounded-md shadow-lg [transform:translateZ(0)]">
      {suggestions.map((suggestion, index) => (
        <button
          key={index}
          type="button"
          className="w-full px-4 py-2 text-left hover:bg-gray-50 focus:outline-none focus:bg-gray-50"
          onClick={() => onSelect(suggestion)}
        >
          {suggestion}
        </button>
      ))}
    </div>
  );
}
