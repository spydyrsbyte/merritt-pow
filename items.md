Initiator Item
    name
    maneuvers
        stances [0-9]:[<uuid>]
        known [0-9]:[<uuid>]
        readied [<uuid>]
        expended [<uuid>]
        granted [<uuid>]
            initial [<uuid>]
    settings
        manuevers
            known
            readied
            stances
            granted
                inital
                total
        level
        modifier
            value
            link
        disciplines[]
            {name
            id
            weapongroups[]
            skill
            count }

flags on
classes
    initiator
        link <uuid>
        disciplines
            add []
            choice []
            list []
        level
            value : formula defaults to @item.level
            delta [0-20] 
                manuevers
                    stances
                    known
                    readied
                    granted
                        initial
                        total