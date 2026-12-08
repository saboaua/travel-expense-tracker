import Link from "next/link";
import { BedDouble, MapPin, Navigation, Pencil, Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { SetupCard } from "@/components/ui/setup-card";
import { directionsUrl, type Hotel } from "@/lib/hotel";
import { cn } from "@/lib/utils";

/** The "Hotel" section of a trip: name, address and a Directions button, or a prompt to add one. */
export function TripHotel({ tripId, hotel }: { tripId: string; hotel: Hotel | null }) {
  if (!hotel) {
    return (
      <SetupCard icon={BedDouble} title="Hotel" help="Keep the name and address here, with directions one tap away" bodyClassName="space-y-0 p-0">
        <Link
          href={`/trips/${tripId}/edit#hotel`}
          className="flex min-h-14 items-center gap-3 px-4 py-2.5 text-sm hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
          data-testid="hotel-add"
        >
          <span className="min-w-0 flex-1 font-semibold">Add your hotel</span>
          <Plus className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        </Link>
      </SetupCard>
    );
  }
  return (
    <SetupCard
      icon={BedDouble}
      title="Hotel"
      help="Where you are staying"
      data-testid="hotel-card"
      end={<Link href={`/trips/${tripId}/edit#hotel`} aria-label="Edit hotel" className={cn(buttonVariants({ variant: "onBrand", size: "icon" }), "h-8 w-8 md:h-8 md:w-8")}><Pencil className="h-4 w-4" aria-hidden="true" /></Link>}
    >
      <div className="min-w-0">
        <h3 className="text-base font-bold leading-tight" data-testid="hotel-name">{hotel.name}</h3>
        {hotel.address && (
          <p className="mt-1 flex items-start gap-1.5 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span data-testid="hotel-address">{hotel.address}</span>
          </p>
        )}
      </div>
      <a
        href={directionsUrl(hotel)}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(buttonVariants({ variant: "outline", size: "xl" }), "w-full gap-2 text-sm")}
        data-testid="hotel-directions"
      >
        <Navigation className="h-4 w-4" aria-hidden="true" /> Directions
      </a>
    </SetupCard>
  );
}
